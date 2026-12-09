#!/usr/bin/env bash
# scripts/buscar-lider.sh "<texto>" — DE SOLO LECTURA (Orden 182). ¿Por qué «Andrés Felipe Cataño Jaramillo» no sale al asignarle una tarea?
#
# SE CORRE COMO ROOT, EN EL SERVIDOR (esta cuenta no puede leer las bases de las otras campañas):
#   bash scripts/buscar-lider.sh "Cataño Jaramillo"
# Pide la clave de root de MySQL (por TCP: -h 127.0.0.1). La sesión se abre en modo SOLO LECTURA (`SET SESSION TRANSACTION READ ONLY`): no puede escribir.
# MYSQL_CMD sirve para probarlo con otro usuario:  MYSQL_CMD="mysql -h 127.0.0.1 -u usuario -N -B" MYSQL_PWD=... bash scripts/buscar-lider.sh "texto"
#
# Recorre TODA base que tenga usuarios, roles, estructura y votantes (las campañas y la Base). El texto se busca en el NOMBRE, sin importar
# mayúsculas ni tildes (la colación de la base). Por cada persona que coincide dice:
#   BD · categoría (el cargo en la estructura: lider, usuario = sublíder, coordinador…) · rol de la cuenta · activo · territorio(s) de su ficha ·
#   votantes por barrio (lo que registró él o su equipo) · y SI SALDRÍA en el selector «Se la asigno a» de tareas.html, y en qué grupo:
#     «Líderes de este barrio»  si tiene al menos un votante en ese barrio, o en su ficha un territorio que es el barrio, está dentro de él o lo CONTIENE
#                               (comuna o municipio) — la regla de lib/tareasZona.js con la Orden 182;
#     «Otros líderes»           en cualquier otro barrio. Sale SIEMPRE si la cuenta está activa, su rol es líder o sublíder y tiene ficha activa en la estructura.
# Si NO saldría, dice por qué (cuenta inactiva, rol que no se asigna —aspirante, testigo, invitado…—, sin ficha activa).
set -uo pipefail
texto="${1:-}"
[[ -n "$texto" ]] || { echo 'Uso: bash scripts/buscar-lider.sh "<texto del nombre>"'; exit 2; }
[[ "$texto" != *"'"* && "$texto" != *'\'* && "$texto" != *'%'* && "$texto" != *'_'* && "$texto" != *';'* ]] || { echo "El texto no puede llevar comillas, barras, % ni _ ni ;"; exit 2; }
[[ ${#texto} -ge 3 ]] || { echo "Escribe al menos 3 letras."; exit 2; }
if [[ -z "${MYSQL_CMD:-}" ]]; then
  read -rsp "Clave de root de MySQL: " MYSQL_PWD; echo
  export MYSQL_PWD
  MYSQL_CMD="mysql -h 127.0.0.1 -P 3306 -u root"
fi
# Siempre en modo SOLO LECTURA: aunque alguien edite una consulta, la sesión no puede escribir.
sql() { $MYSQL_CMD --init-command="SET SESSION TRANSACTION READ ONLY" -N -B -e "$1" 2>&1; }
bases=$(sql "SELECT table_schema FROM information_schema.tables
  WHERE table_name IN ('usuarios','roles','estructura','votantes') AND table_schema NOT IN ('mysql','sys','performance_schema','information_schema')
  GROUP BY table_schema HAVING COUNT(DISTINCT table_name) = 4 ORDER BY table_schema") || true
[[ -n "$bases" && "$bases" != ERROR* ]] || { echo "No pude conectarme o no encontré ninguna campaña: $bases"; exit 1; }
total=0
for b in $bases; do
  [[ "$b" =~ ^[A-Za-z0-9_]+$ ]] || { echo "Salto la base «$b» (nombre raro)."; continue; }
  filas=$(sql "SELECT u.id, u.nombre, r.nombre, u.activo,
         COALESCE(GROUP_CONCAT(DISTINCT CONCAT(e.cargo, IF(e.activo = 1, '', ' (ficha inactiva)')) SEPARATOR ', '), 'SIN FICHA'),
         COALESCE(MAX(e.activo), 0)
       FROM \`$b\`.usuarios u JOIN \`$b\`.roles r ON r.id = u.rol_id LEFT JOIN \`$b\`.estructura e ON e.usuario_id = u.id
      WHERE u.nombre LIKE '%$texto%' GROUP BY u.id, u.nombre, r.nombre, u.activo ORDER BY u.nombre")
  [[ -n "$filas" ]] || continue
  if [[ "$filas" == ERROR* ]]; then echo "== BD $b: $filas"; continue; fi
  hay_puente=$(sql "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = '$b' AND table_name = 'estructura_territorios'")
  hay_terr=$(sql "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = '$b' AND table_name = 'territorios'")
  while IFS=$'\t' read -r id nombre rol activo categoria ficha_activa; do
    total=$((total + 1))
    echo "=================================================================="
    echo "BD:         $b"
    echo "Persona:    $nombre   (usuario #$id)"
    echo "Categoría:  $categoria        Rol de la cuenta: $rol        Activo: $([[ "$activo" == 1 ]] && echo sí || echo NO)"
    # Territorio(s) de su ficha
    if [[ "$hay_terr" == 1 ]]; then
      union="SELECT e.territorio_id FROM \`$b\`.estructura e WHERE e.usuario_id = $id AND e.activo = 1 AND e.territorio_id IS NOT NULL"
      [[ "$hay_puente" == 1 ]] && union="$union UNION SELECT et.territorio_id FROM \`$b\`.estructura_territorios et JOIN \`$b\`.estructura e ON e.id = et.estructura_id WHERE e.usuario_id = $id AND e.activo = 1"
      echo "Territorio de su ficha:"
      sql "SELECT CONCAT('   · ', COALESCE(t.tipo, '?'), ' ', COALESCE(t.nombre, CONCAT('(id ', x.territorio_id, ' no existe en la vista territorios)')), IF(p.nombre IS NULL, '', CONCAT(' · ', p.nombre)))
             FROM ($union) x LEFT JOIN \`$b\`.territorios t ON t.id = x.territorio_id LEFT JOIN \`$b\`.territorios p ON p.id = t.padre_id" | sed '/^$/d' | { grep . || echo "   (ninguno: sin territorio en la ficha)"; }
      echo "Votantes por barrio (los que registró él o su equipo):"
      sql "SELECT CONCAT('   · ', COALESCE(t.nombre, '(sin barrio)'), ': ', COUNT(*))
             FROM \`$b\`.votantes v LEFT JOIN \`$b\`.territorios t ON t.id = v.territorio_id
            WHERE v.lider_id = $id OR v.sublider_id = $id
               OR v.lider_id IN (SELECT es.usuario_id FROM \`$b\`.estructura es WHERE es.cargo = 'usuario' AND es.activo = 1 AND es.supervisor_id = $id)
            GROUP BY t.nombre ORDER BY COUNT(*) DESC LIMIT 40" | { grep . || echo "   (ninguno: no tiene votantes)"; }
    else
      echo "   (esta base no tiene la tabla/vista territorios: no se puede mirar la ficha ni los barrios)"
    fi
    # Veredicto
    echo "¿Sale en «Se la asigno a»?"
    if [[ "$activo" != 1 ]]; then echo "   NO: la cuenta está INACTIVA (el selector solo ofrece cuentas activas)."
    elif [[ "$rol" != "lider" && "$rol" != "sublider" ]]; then echo "   NO COMO LÍDER: su rol es «$rol» (el selector solo ofrece líderes y sublíderes; un aspirante o un testigo no se asigna)."
    elif [[ "$ficha_activa" != 1 ]]; then echo "   NO: no tiene ficha ACTIVA en la estructura, así que no cuelga de ningún coordinador y nadie lo tiene en su alcance."
    else
      echo "   SÍ. Con un barrio elegido:"
      echo "     · en un barrio donde tenga votantes, o en cuya ficha figure ese barrio, la comuna o el municipio que lo contiene → «Líderes de este barrio»"
      echo "     · en cualquier otro barrio → «Otros líderes» (nunca se esconde)"
      echo "     (Falta además que quien asigna lo tenga en su alcance: el administrador, a todos; el coordinador, a los de su rama.)"
    fi
  done <<< "$filas"
done
echo "=================================================================="
echo "Coincidencias con «$texto»: $total"
[[ $total -gt 0 ]] || echo "Nadie con ese texto en el nombre en ninguna base. Prueba con un solo apellido (3 letras o más)."
