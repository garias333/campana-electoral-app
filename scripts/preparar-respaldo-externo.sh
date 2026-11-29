#!/usr/bin/env bash
#
# scripts/preparar-respaldo-externo.sh — ORDEN 161: deja LISTA, cada noche, una copia de TODAS las bases del
# servidor para que el PC de la oficina (Windows) la baje por sftp. NO envía nada a ninguna parte: solo prepara.
#
# SE CORRE COMO ROOT, EN EL SERVIDOR, DESDE CRON, Y DESDE UNA COPIA DE ROOT (ver «INSTALACIÓN»). No se corre
# desde `electoral`, y la copia del repositorio NO es la que va en el cron.
#
# Uso:
#   preparar-respaldo-externo.sh            hace el respaldo
#   preparar-respaldo-externo.sh --simular  NO escribe nada: comprueba credenciales, lista las bases que
#                                           respaldaría, mide el disco y dice si el respaldo cabría
#   preparar-respaldo-externo.sh --ayuda
#
# Salida: 0 = todas las bases OK · 1 = alguna base FALLÓ (o ninguna salió) · 2 = no pudo ni empezar
# (credenciales, permisos, otra corrida en curso) · 3 = el disco no alcanza.
#
# ------------------------------------------------------------------------------------------------------
# QUÉ DEJA, Y DÓNDE  (/srv/respaldos-externos es la raíz de la «jaula» sftp de `respaldoweb`)
#
#   /srv/respaldos-externos/ESTADO.txt          lo ÚLTIMO que pasó, SIEMPRE (también si todo falló): fecha,
#                                               resultado y cuándo es la última copia buena. Es lo primero
#                                               que debe mirar el PC: si su fecha es vieja, el cron no corrió.
#   /srv/respaldos-externos/ultimo/             la copia que se baja:
#       <base>.sql.gz   uno por base, volcado completo (tablas, vistas, rutinas, disparadores, eventos)
#       MANIFIESTO.txt  fecha y OK/FALLA POR BASE, con bytes, tablas, sha256 y de qué corrida es cada copia
#       SHA256SUMS      para `sha256sum -c` (en Windows: Get-FileHash) tras bajarlas
#
#   Solo se guarda UNA copia en el servidor (la de anoche): el historial lo lleva el PC. El volcado de cada
#   noche se arma en una carpeta oculta y reemplaza a `ultimo` de golpe; nunca se ve una copia a medias.
#
# SI UNA BASE FALLA, el resto sale igual, y de la que falló se CONSERVA la copia de la noche anterior
# (marcada FALLA en el manifiesto, con la fecha de esa copia): más vale una copia de ayer que ninguna. Si
# fallan TODAS, `ultimo` no se toca y ESTADO.txt lo dice. Un respaldo que falla no avisa por sí solo: por eso
# el PC tiene que mirar ESTADO.txt y MANIFIESTO.txt, no solo bajar archivos.
#
# CÓMO SABE QUE UN VOLCADO SIRVE (se comprueba el CONTENIDO, no el tamaño):
#   El usuario de MySQL no tiene el privilegio PROCESS; sin --no-tablespaces, mysqldump termina «bien» con un
#   archivo de encabezado y SIN DATOS, de un tamaño creíble (reglas del CTC, nº 9). Por eso cada volcado
#   debe: pasar `gzip -t`, traer tantos CREATE TABLE como tablas tiene la base, traer INSERT si la base tiene
#   filas, y terminar en «-- Dump completed». Si no, esa base es FALLA y el motivo queda en el manifiesto.
#
# QUÉ BASES: todas las del servidor menos mysql, sys, information_schema y performance_schema.
#   RESPALDO_EXCLUIR="una otra"   las deja fuera (nombres exactos, separados por espacio)
#   RESPALDO_SOLO="una otra"      respalda solo esas
#
# ------------------------------------------------------------------------------------------------------
# SEGURIDAD
#
#  · LA CLAVE DE MYSQL NO VA EN NINGUNA LÍNEA DE COMANDOS NI EN ESTE ARCHIVO. Está en /etc/respaldo-externo/
#    mysql.cnf (root, modo 0600) y se pasa con --defaults-extra-file. El script se niega a correr si ese
#    archivo no es del usuario que lo ejecuta o lo puede leer otro.
#  · UN CRON DE ROOT QUE EJECUTA UN ARCHIVO QUE OTRO PUEDE EDITAR ES UN ROOT PARA ESE OTRO. La carpeta del
#    repositorio la escriben varias cuentas (ACL). Por eso se instala una copia de root en /usr/local/sbin, y
#    por eso, corrido como root, el script SE NIEGA si él mismo o su carpeta no son de root o los puede escribir
#    otro. Cada vez que cambie este archivo en el repositorio, hay que volver a instalar la copia.
#  · El volcado va con nice e ionice al mínimo: las siete aplicaciones siguen atendiendo mientras se hace.
#
# ------------------------------------------------------------------------------------------------------
# INSTALACIÓN (como root, una sola vez; cada paso se puede repetir sin daño)
#
#  1. Usuario y jaula (el grupo `respaldoweb` lo crea useradd; es el que puede leer `ultimo`):
#       useradd --system --home-dir /srv/respaldos-externos --shell /usr/sbin/nologin --no-create-home respaldoweb
#       install -d -m 0755 -o root -g root /srv/respaldos-externos
#  2. Cuenta de MySQL de SOLO LECTURA (la clave: larga, sin comillas):
#       mysql -h 127.0.0.1 -P 3306 -u root -p
#         CREATE USER 'respaldo'@'127.0.0.1' IDENTIFIED BY '<clave>';
#         CREATE USER 'respaldo'@'localhost' IDENTIFIED BY '<clave>';
#         GRANT SELECT, SHOW VIEW, TRIGGER, EVENT, SHOW_ROUTINE ON *.* TO 'respaldo'@'127.0.0.1';
#         GRANT SELECT, SHOW VIEW, TRIGGER, EVENT, SHOW_ROUTINE ON *.* TO 'respaldo'@'localhost';
#       (LAS DOS CUENTAS, y no por manía: este MySQL tiene skip_name_resolve = OFF, así que una conexión a
#        127.0.0.1 puede llegar como 'localhost' y con una sola cuenta da «Access denied» que parece clave mala.
#        Probado: con esos cinco privilegios, y sin PROCESS ni RELOAD, vuelca tablas, vistas, rutinas,
#        disparadores y eventos.)
#  3. Las credenciales, en un archivo que solo lee root:
#       install -d -m 0700 -o root -g root /etc/respaldo-externo
#       install -m 0600 -o root -g root /dev/null /etc/respaldo-externo/mysql.cnf
#       y escribir en él:      [client]
#                              user=respaldo
#                              password="<clave>"      (entre comillas dobles: una # sin ellas corta la clave)
#                              host=127.0.0.1
#                              port=3306
#                              get-server-public-key=1   (por si el MySQL no ofrece TLS: sin esto, la cuenta nueva da
#                              «Authentication requires secure connection»; por el loopback no tiene riesgo)
#  4. La copia de ROOT del script (repetir cada vez que cambie en el repositorio):
#       install -o root -g root -m 0750 /home/appestrategia-electoral/htdocs/electoral.appestrategia.net/scripts/preparar-respaldo-externo.sh /usr/local/sbin/
#  5. Probarlo, primero sin escribir y luego de verdad:
#       /usr/local/sbin/preparar-respaldo-externo.sh --simular
#       /usr/local/sbin/preparar-respaldo-externo.sh
#       cat /srv/respaldos-externos/ESTADO.txt /srv/respaldos-externos/ultimo/MANIFIESTO.txt
#  6. sshd: al FINAL de /etc/ssh/sshd_config (después del bloque «Match Address 169.254.0.0/16»):
#       Match User respaldoweb
#           ChrootDirectory /srv/respaldos-externos
#           ForceCommand internal-sftp -R
#           AuthorizedKeysFile /etc/ssh/authorized_keys/%u
#           AuthenticationMethods publickey
#           AllowTcpForwarding no
#           X11Forwarding no
#           PermitTTY no
#       (-R = solo lectura: el PC no puede borrar nada del servidor. La llave va FUERA de la jaula, en un
#        archivo de root; dentro de ella la podría tocar el propio usuario.) Antes de recargar, con la
#        sesión actual abierta:      sshd -t && systemctl reload ssh
#  7. La llave pública del PC de la oficina (la que genera Windows con ssh-keygen -t ed25519; solo la PÚBLICA):
#       install -d -m 0755 -o root -g root /etc/ssh/authorized_keys
#       echo 'restrict ssh-ed25519 AAAA… oficina-windows' > /etc/ssh/authorized_keys/respaldoweb
#       chmod 0644 /etc/ssh/authorized_keys/respaldoweb
#  8. El cron (05:00 UTC = medianoche en Colombia) y la rotación del log:
#       /etc/cron.d/respaldo-externo:
#         0 5 * * * root /usr/local/sbin/preparar-respaldo-externo.sh >> /var/log/respaldo-externo.log 2>&1
#       /etc/logrotate.d/respaldo-externo:
#         /var/log/respaldo-externo.log { weekly  rotate 8  compress  missingok  notifempty }
#
# NO PROBADO desde aquí: los pasos 1, 6, 7 y 8 (usuario, sshd, llave y cron) — tocan root y sshd y esta
# cuenta no puede hacerlos. Lo que sí tiene prueba es el script: scripts/probar-preparar-respaldo-externo.sh.
# ------------------------------------------------------------------------------------------------------

set -uo pipefail

DESTINO="${RESPALDO_DESTINO:-/srv/respaldos-externos}"
CNF="${RESPALDO_CNF:-/etc/respaldo-externo/mysql.cnf}"
GRUPO="${RESPALDO_GRUPO:-respaldoweb}"
EXCLUIR="${RESPALDO_EXCLUIR:-}"
SOLO="${RESPALDO_SOLO:-}"
PLAZO="${RESPALDO_PLAZO:-2h}"                   # tope POR BASE; un volcado colgado no frena a las demás para siempre
MYSQLDUMP="${RESPALDO_MYSQLDUMP:-mysqldump}"
MYSQL="${RESPALDO_MYSQL:-mysql}"
SISTEMA_RE='^(information_schema|performance_schema|mysql|sys)$'

TMP=""
SIMULAR=0
INICIO_S=$SECONDS

fecha_utc() { date -u +%Y-%m-%dT%H:%M:%SZ; }
log() { printf '[%s] %s\n' "$(fecha_utc)" "$*"; }
salir() { local codigo=$1; shift; log "$*" >&2; exit "$codigo"; }

# --- seguridad de archivos ------------------------------------------------------------------------------
# archivo_seguro <ruta> <uid-dueño-esperado> [estricto]
#   Es del uid dado y NADIE más puede escribirlo; con «estricto», nadie más puede ni leerlo (las credenciales).
#   `stat %a` con ACL da la MÁSCARA en los bits de grupo: si la máscara no deja escribir, ninguna entrada
#   con nombre puede escribir tampoco.
archivo_seguro() {
  local ruta=$1 uid=$2 estricto=${3:-} dueno modo
  [[ -e $ruta ]] || return 1
  dueno=$(stat -c %u -- "$ruta") || return 1
  modo=$(stat -c %a -- "$ruta") || return 1
  [[ $dueno == "$uid" ]] || return 1
  modo=$((8#$modo))
  if [[ -n $estricto ]]; then
    (( (modo & 077) == 0 )) || return 1
  else
    (( (modo & 022) == 0 )) || return 1
  fi
  return 0
}

# script_de_confianza <uid> <ruta-del-script>: el script y la carpeta que lo contiene son de ese uid y de nadie más escribibles.
# Como root el uid es 0; la suite lo llama con el suyo para probar la misma lógica sin ser root.
script_de_confianza() {
  local uid=$1 propio carpeta
  propio=$(readlink -f -- "$2") || return 1
  carpeta=$(dirname -- "$propio")
  archivo_seguro "$propio" "$uid" && archivo_seguro "$carpeta" "$uid"
}

# --- limpieza --------------------------------------------------------------------------------------------
limpiar() {
  if [[ -n $TMP && $TMP == "$DESTINO"/.tmp-* && -d $TMP ]]; then rm -rf -- "$TMP"; fi
}

# --- MySQL -----------------------------------------------------------------------------------------------
mysql_q() { "$MYSQL" --defaults-extra-file="$CNF" -N -B -e "$1"; }

# manifiesto: quita comillas dobles y saltos de línea de un texto libre
plano() { printf '%s' "$1" | tr '\n\r\t"' '    ' | sed -E 's/  +/ /g; s/^ //; s/ $//' | cut -c1-300; }

# conteos de un volcado ya comprimido, en UNA pasada: «creates inserts fin» (fin=1 si la última línea no vacía es «-- Dump completed»)
contar_volcado() {
  gzip -dc -- "$1" | LC_ALL=C awk '
    /^CREATE TABLE / { c++ }
    /^INSERT INTO /  { i++ }
    $0 != ""         { fin = ($0 ~ /^-- Dump completed/) ? 1 : 0 }
    END { printf "%d %d %d\n", c, i, fin }'
}

# ¿Qué dice el manifiesto anterior de esta base? Devuelve la fecha de su copia («copia_de=») o nada.
copia_anterior_de() {
  local base=$1 manifiesto=$DESTINO/ultimo/MANIFIESTO.txt
  [[ -f $manifiesto && -f $DESTINO/ultimo/$base.sql.gz ]] || return 0
  awk -v b="$base" '($1 == "OK" || $1 == "FALLA") && $2 == b { for (k = 3; k <= NF; k++) if ($k ~ /^copia_de=/) { sub(/^copia_de=/, "", $k); print $k; exit } }' "$manifiesto"
}

main() {
  case "${1:-}" in
    --simular) SIMULAR=1 ;;
    --ayuda|-h) sed -n '2,34p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'; exit 0 ;;
    '') ;;
    *) salir 2 "Opción desconocida: $1 (use --simular o --ayuda)." ;;
  esac

  local yo=$EUID
  # Como root, el script y su carpeta tienen que ser de root y de nadie más.
  if (( yo == 0 )) && ! script_de_confianza 0 "${BASH_SOURCE[0]}"; then
    salir 2 "ME NIEGO A CORRER COMO ROOT: este script (o su carpeta) no es de root o lo puede escribir otra cuenta. Instale la copia de root: install -o root -g root -m 0750 <repositorio>/scripts/preparar-respaldo-externo.sh /usr/local/sbin/ y corra ESA."
  fi
  archivo_seguro "$CNF" "$yo" estricto || salir 2 "Las credenciales ($CNF) no existen, no son de este usuario o las puede leer otra cuenta (debe ser modo 0600)."
  command -v "$MYSQLDUMP" >/dev/null 2>&1 || salir 2 "No encuentro mysqldump ($MYSQLDUMP)."
  command -v "$MYSQL" >/dev/null 2>&1 || salir 2 "No encuentro el cliente mysql ($MYSQL)."
  mysql_q 'SELECT 1' >/dev/null 2>&1 || salir 2 "No pude entrar a MySQL con $CNF (¿clave, host o cuenta?). Pruebe: mysql --defaults-extra-file=$CNF -e 'SELECT 1'"

  # --- una sola corrida a la vez ---
  if (( ! SIMULAR )); then
    mkdir -p -- "$DESTINO" || salir 2 "No pude crear $DESTINO."
    if (( yo == 0 )); then chown root:root -- "$DESTINO"; chmod 0755 -- "$DESTINO"; fi   # raíz de la jaula sftp: de root y sin escritura ajena
    exec 9>"$DESTINO/.bloqueo"
    flock -n 9 || salir 2 "Ya hay otra corrida del respaldo en curso (o quedó una colgada): no hago nada."
  fi

  # --- qué bases ---
  local bases=() b
  while IFS= read -r b; do
    [[ -n $b ]] || continue
    [[ $b =~ $SISTEMA_RE ]] && continue
    if [[ -n $SOLO ]]; then [[ " $SOLO " == *" $b "* ]] || continue; fi
    [[ " $EXCLUIR " == *" $b "* ]] && continue
    bases+=("$b")
  done < <(mysql_q 'SELECT SCHEMA_NAME FROM information_schema.SCHEMATA ORDER BY SCHEMA_NAME')
  (( ${#bases[@]} > 0 )) || salir 1 "No hay ninguna base que respaldar (¿RESPALDO_SOLO mal escrito, o la cuenta no ve ninguna?)."

  # --- tablas, filas y tamaño por base (con las estadísticas al día, no las de hace 24 h) ---
  declare -A TABLAS FILAS BYTES
  local esq t f by total_bytes=0
  while IFS=$'\t' read -r esq t f by; do
    TABLAS[$esq]=$t; FILAS[$esq]=$f; BYTES[$esq]=$by
  done < <(mysql_q "SET SESSION information_schema_stats_expiry = 0;
    SELECT TABLE_SCHEMA, COUNT(*), COALESCE(SUM(TABLE_ROWS), 0), COALESCE(SUM(DATA_LENGTH + INDEX_LENGTH), 0)
      FROM information_schema.TABLES WHERE TABLE_TYPE = 'BASE TABLE' GROUP BY TABLE_SCHEMA")
  for b in "${bases[@]}"; do total_bytes=$(( total_bytes + ${BYTES[$b]:-0} )); done

  # --- disco: el volcado comprimido pesa bastante menos que los datos; si ni los datos caben, no se empieza ---
  local libre existente=$DESTINO
  while [[ ! -d $existente ]]; do existente=$(dirname -- "$existente"); done      # la simulación no crea nada: se mide el ancestro que exista
  libre=$(df -B1 --output=avail -- "$existente" 2>/dev/null | tail -n 1 | tr -d ' ')
  if [[ -n $libre ]] && (( libre < total_bytes )); then
    log "DISCO INSUFICIENTE: libres $libre bytes, datos de las bases $total_bytes bytes." >&2
    (( SIMULAR )) || escribir_estado FALLA 0 "${#bases[@]}" NO "disco insuficiente"
    exit 3
  fi

  if (( SIMULAR )); then
    log "SIMULACIÓN: no se escribe nada. Credenciales y acceso a MySQL: bien."
    log "Bases que se respaldarían (${#bases[@]}):"
    for b in "${bases[@]}"; do printf '    %-40s tablas=%s filas≈%s datos=%s bytes\n' "$b" "${TABLAS[$b]:-0}" "${FILAS[$b]:-0}" "${BYTES[$b]:-0}"; done
    log "Destino: $DESTINO · libre: ${libre:-?} bytes · datos de las bases: $total_bytes bytes"
    if getent group "$GRUPO" >/dev/null 2>&1; then log "Grupo de lectura «$GRUPO»: existe."; else log "AVISO: el grupo «$GRUPO» NO existe: los archivos quedarían legibles solo por root."; fi
    exit 0
  fi

  trap limpiar EXIT

  # --- restos de una corrida que se cortó (con el cerrojo en la mano, ninguna otra está en marcha) ---
  local resto
  for resto in "$DESTINO"/.tmp-*; do [[ -d $resto ]] && { log "Quito los restos de una corrida cortada: $resto"; rm -rf -- "$resto"; }; done
  if [[ ! -d $DESTINO/ultimo && -d $DESTINO/ultimo.anterior ]]; then log "Recupero «ultimo» de «ultimo.anterior» (la corrida anterior se cortó entre dos pasos)."; mv -T -- "$DESTINO/ultimo.anterior" "$DESTINO/ultimo"; fi
  [[ -d $DESTINO/ultimo.anterior ]] && rm -rf -- "$DESTINO/ultimo.anterior"

  TMP="$DESTINO/.tmp-$(date -u +%Y%m%dT%H%M%SZ)-$$"
  mkdir -m 0700 -- "$TMP" || salir 2 "No pude crear $TMP."

  local prefijo=()
  command -v nice >/dev/null 2>&1 && prefijo+=(nice -n 19)
  command -v ionice >/dev/null 2>&1 && prefijo+=(ionice -c 3)

  local ahora; ahora=$(fecha_utc)
  local lineas=() ok=0 falla=0 base salida err detalle st creates inserts fin esperadas sha bytes previa
  log "Respaldo de ${#bases[@]} base(s) hacia $DESTINO/ultimo"

  for base in "${bases[@]}"; do
    detalle=""
    salida="$TMP/$base.sql.gz"; err="$TMP/.err-$base.txt"
    if [[ ! $base =~ ^[A-Za-z0-9_.-]+$ ]]; then
      detalle="el nombre de la base trae caracteres que no se admiten en un nombre de archivo"
    else
      "${prefijo[@]}" timeout "$PLAZO" "$MYSQLDUMP" --defaults-extra-file="$CNF" \
          --single-transaction --routines --triggers --events --no-tablespaces --hex-blob \
          --default-character-set=utf8mb4 --set-gtid-purged=OFF -- "$base" 2>"$err" | gzip -c > "$salida"
      st=("${PIPESTATUS[@]}")
      if (( st[0] != 0 )); then
        detalle="mysqldump terminó con código ${st[0]}$( (( st[0] == 124 )) && printf ' (venció el plazo de %s)' "$PLAZO"): $(plano "$(head -c 400 "$err")")"
      elif (( st[1] != 0 )); then
        detalle="gzip terminó con código ${st[1]} (¿disco lleno?)"
      elif ! gzip -t -- "$salida" 2>/dev/null; then
        detalle="el .gz no pasa gzip -t"
      else
        read -r creates inserts fin < <(contar_volcado "$salida")
        esperadas=${TABLAS[$base]:-0}
        if (( creates < esperadas )); then
          detalle="el volcado trae $creates CREATE TABLE y la base tiene $esperadas tablas"
        elif (( inserts == 0 )) && (( ${FILAS[$base]:-0} > 0 )); then
          detalle="el volcado no trae ni un INSERT y la base tiene filas (la trampa del encabezado sin datos)"
        elif (( fin != 1 )); then
          detalle="el volcado no termina en «-- Dump completed» (quedó cortado)"
        fi
      fi
    fi

    if [[ -z $detalle ]]; then
      bytes=$(stat -c %s -- "$salida"); sha=$(sha256sum -- "$salida" | cut -d' ' -f1)
      lineas+=("$(printf 'OK     %s archivo=%s.sql.gz bytes=%s tablas=%s inserts=%s sha256=%s copia_de=%s' "$base" "$base" "$bytes" "$creates" "$inserts" "$sha" "$ahora")")
      ok=$((ok + 1)); log "OK     $base ($bytes bytes comprimidos, $creates tablas)"
    else
      rm -f -- "$salida"
      # Se conserva la copia de la noche anterior de esta base, si la hay: un enlace duro, sin copiar nada.
      previa=$(copia_anterior_de "$base")
      if [[ -n $previa ]] && ln -- "$DESTINO/ultimo/$base.sql.gz" "$salida" 2>/dev/null; then
        bytes=$(stat -c %s -- "$salida"); sha=$(sha256sum -- "$salida" | cut -d' ' -f1)
        lineas+=("$(printf 'FALLA  %s detalle="%s" conserva=SI archivo=%s.sql.gz bytes=%s sha256=%s copia_de=%s' "$base" "$(plano "$detalle")" "$base" "$bytes" "$sha" "$previa")")
      else
        lineas+=("$(printf 'FALLA  %s detalle="%s" conserva=NO' "$base" "$(plano "$detalle")")")
      fi
      falla=$((falla + 1)); log "FALLA  $base — $detalle" >&2
    fi
    rm -f -- "$err"
  done

  local resultado=OK; (( falla > 0 )) && resultado=FALLA
  local dur=$(( SECONDS - INICIO_S ))

  if (( ok == 0 )); then
    escribir_estado FALLA "$ok" "$falla" NO "ninguna base salió bien; «ultimo» queda como estaba"
    salir 1 "NINGUNA base salió bien: «ultimo» no se toca."
  fi

  {
    printf 'FECHA_UTC=%s\n' "$ahora"
    printf 'SERVIDOR=%s\n' "${HOSTNAME:-desconocido}"
    printf 'RESULTADO=%s\n' "$resultado"
    printf 'BASES_OK=%s\nBASES_FALLA=%s\n' "$ok" "$falla"
    printf 'DURACION_SEGUNDOS=%s\n' "$dur"
    printf -- '---\n'
    printf '%s\n' "${lineas[@]}" | sort -k2,2
  } > "$TMP/MANIFIESTO.txt"
  ( cd "$TMP" && sha256sum -- *.sql.gz > SHA256SUMS )

  chmod 0750 -- "$TMP"; chmod 0640 -- "$TMP"/*
  if (( yo == 0 )); then
    chown -R root:root -- "$TMP"
    if getent group "$GRUPO" >/dev/null 2>&1; then chgrp -R "$GRUPO" -- "$TMP"
    else log "AVISO: el grupo «$GRUPO» no existe: la copia queda legible solo por root." >&2; fi
  fi

  # --- el reemplazo: la copia vieja a un lado, la nueva en su lugar, y la vieja afuera ---
  [[ -d $DESTINO/ultimo ]] && mv -T -- "$DESTINO/ultimo" "$DESTINO/ultimo.anterior"
  mv -T -- "$TMP" "$DESTINO/ultimo" || salir 2 "No pude poner la copia nueva en $DESTINO/ultimo."
  TMP=""
  rm -rf -- "$DESTINO/ultimo.anterior"

  escribir_estado "$resultado" "$ok" "$falla" SI ""
  log "RESULTADO=$resultado · bases OK: $ok · FALLA: $falla · ${dur}s"
  (( falla == 0 )) || exit 1
  exit 0
}

# ESTADO.txt: lo último que pasó, SIEMPRE. Se escribe aparte y se mueve de un golpe.
# escribir_estado <resultado> <bases_ok> <bases_falla> <ultimo_reemplazado SI|NO> <nota>
escribir_estado() {
  local f=$DESTINO/ESTADO.txt buena=""
  [[ -f $DESTINO/ultimo/MANIFIESTO.txt ]] && buena=$(sed -n 's/^FECHA_UTC=//p' "$DESTINO/ultimo/MANIFIESTO.txt" | head -n 1)
  [[ $4 == SI ]] && buena=$(fecha_utc)
  mkdir -p -- "$DESTINO" 2>/dev/null
  {
    printf 'FECHA_UTC=%s\n' "$(fecha_utc)"
    printf 'RESULTADO=%s\n' "$1"
    printf 'BASES_OK=%s\nBASES_FALLA=%s\n' "$2" "$3"
    printf 'ULTIMO_REEMPLAZADO=%s\n' "$4"
    printf 'ULTIMA_COPIA_UTC=%s\n' "${buena:-ninguna}"
    if [[ -n $5 ]]; then printf 'NOTA=%s\n' "$5"; fi
  } > "$f.nuevo" && chmod 0644 -- "$f.nuevo" && mv -f -- "$f.nuevo" "$f"
}

# Corre `main` solo si se EJECUTA; si se hace `source`, quedan definidas las funciones (así las prueba la suite).
if [[ ${BASH_SOURCE[0]} == "$0" ]]; then main "$@"; fi
