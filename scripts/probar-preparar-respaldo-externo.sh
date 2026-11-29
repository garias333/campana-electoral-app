#!/usr/bin/env bash
#
# scripts/probar-preparar-respaldo-externo.sh — prueba de scripts/preparar-respaldo-externo.sh (orden 161),
# contra un mysqld PRIVADO (scripts/montar-mysqld-prueba.sh, puerto 33099). Nunca toca el MySQL real (3306).
#
# Lo que prueba, con la MISMA cuenta de solo lectura que se documenta para producción (SELECT, SHOW VIEW, TRIGGER,
# EVENT, SHOW_ROUTINE; sin PROCESS ni RELOAD) y con una clave que lleva «#»:
#   · el respaldo, el manifiesto, SHA256SUMS y los permisos; · que la clave no aparece en ningún archivo ni en el log;
#   · que un volcado RESTAURA igual (geometría, binarios, utf8mb4, vista, disparador, función y evento);
#   · --simular no escribe nada; · credenciales con permisos flojos o clave mala: se niega;
#   · dos corridas a la vez: la segunda se niega; · una base que falla conserva la copia de anoche;
#   · el volcado «de encabezado sin datos», el cortado y el vacío se detectan; · todas fallan: `ultimo` no se toca;
#   · restos de una corrida cortada; · exclusión de bases; · nombre de base raro; · plazo vencido; · disco insuficiente;
#   · archivo_seguro (la defensa de root contra un script editable por otros).
#
# USO (con el mysqld de prueba ya arriba):  bash scripts/probar-preparar-respaldo-externo.sh
set -uo pipefail

AQUI=$(cd "$(dirname "$0")" && pwd)
SCRIPT="${SCRIPT_A_PROBAR:-$AQUI/preparar-respaldo-externo.sh}"
PUERTO=33099
MY=(mysql -h127.0.0.1 -P$PUERTO -uroot)
CLAVE='Cl4ve#Sec_reta!x'
USUARIO=rtest_resp
FALLOS=0
paso() { local texto=$1; shift; if "$@" >/dev/null 2>&1; then echo "  ok   $texto"; else FALLOS=$((FALLOS + 1)); echo "  FALLA $texto"; fi; }

command -v mysql >/dev/null && command -v mysqldump >/dev/null || { echo "Me niego: faltan mysql/mysqldump."; exit 2; }
"${MY[@]}" -e 'SELECT 1' >/dev/null 2>&1 || { echo "Me niego: no hay un mysqld de prueba en 127.0.0.1:$PUERTO (scripts/montar-mysqld-prueba.sh)."; exit 2; }
AJENAS=$("${MY[@]}" -N -B -e "SELECT COUNT(*) FROM information_schema.SCHEMATA WHERE SCHEMA_NAME NOT IN ('information_schema','performance_schema','mysql','sys') AND SCHEMA_NAME NOT LIKE 'rtest\\_%'")
[[ $AJENAS == 0 ]] || { echo "Me niego: el servidor del puerto $PUERTO tiene bases que no son de esta prueba ($AJENAS). Uso solo un mysqld privado vacío."; exit 2; }

TRABAJO=$(mktemp -d "${TMPDIR:-/tmp}/respaldo-prueba.XXXXXX")
limpiar_prueba() {
  if [[ -n ${PROBAR_CONSERVAR:-} ]]; then echo "(se conserva $TRABAJO)"; else rm -rf -- "$TRABAJO"; fi
  "${MY[@]}" -e "DROP DATABASE IF EXISTS rtest_a; DROP DATABASE IF EXISTS rtest_b; DROP DATABASE IF EXISTS rtest_vacia; DROP DATABASE IF EXISTS rtest_a_rest; DROP DATABASE IF EXISTS rtest_b_rest;
    DROP DATABASE IF EXISTS \`rtest_ra ro\`; DROP USER IF EXISTS '$USUARIO'@'127.0.0.1'; DROP USER IF EXISTS '$USUARIO'@'localhost'" >/dev/null 2>&1
}
trap limpiar_prueba EXIT
DEST="$TRABAJO/destino"
CNF="$TRABAJO/mysql.cnf"
BIN="$TRABAJO/bin"; mkdir -p "$BIN"

# --- la cuenta de solo lectura, tal como se documenta ---
"${MY[@]}" -e "
  DROP DATABASE IF EXISTS rtest_a; DROP DATABASE IF EXISTS rtest_b; DROP DATABASE IF EXISTS rtest_vacia;
  DROP USER IF EXISTS '$USUARIO'@'127.0.0.1'; DROP USER IF EXISTS '$USUARIO'@'localhost';
  CREATE USER '$USUARIO'@'127.0.0.1' IDENTIFIED BY '$CLAVE';
  CREATE USER '$USUARIO'@'localhost' IDENTIFIED BY '$CLAVE';
  GRANT SELECT, SHOW VIEW, TRIGGER, EVENT, SHOW_ROUTINE ON *.* TO '$USUARIO'@'127.0.0.1';
  GRANT SELECT, SHOW VIEW, TRIGGER, EVENT, SHOW_ROUTINE ON *.* TO '$USUARIO'@'localhost';" || { echo "No pude crear la cuenta de prueba."; exit 2; }

# --- tres bases: una con de todo, una con volumen y una con tablas vacías ---
"${MY[@]}" --default-character-set=utf8mb4 -e "
  CREATE DATABASE rtest_a CHARACTER SET utf8mb4; USE rtest_a;
  CREATE TABLE territorios (id INT PRIMARY KEY, nombre VARCHAR(80), punto POINT NOT NULL SRID 4326, foto BLOB, SPATIAL INDEX (punto));
  INSERT INTO territorios VALUES (1, 'Peñalosa ñandú 😀', ST_GeomFromText('POINT(5.07 -75.51)', 4326), 0xDEADBEEF00FF),
                                 (2, 'Cañón del Río', ST_GeomFromText('POINT(4.5 -74.1)', 4326), NULL);
  CREATE TABLE votos (id INT AUTO_INCREMENT PRIMARY KEY, t INT, n INT);
  CREATE TABLE bitacora (id INT PRIMARY KEY, txt TEXT);
  INSERT INTO votos (t, n) VALUES (1, 5), (1, NULL), (2, 7);
  INSERT INTO bitacora VALUES (1, 'línea uno\nlínea \"dos\" con comilla simple '' y barra \\\\');
  CREATE VIEW v_resumen AS SELECT t, COUNT(*) AS c FROM votos GROUP BY t;
  CREATE TRIGGER tg_votos BEFORE INSERT ON votos FOR EACH ROW SET NEW.n = IFNULL(NEW.n, 0);
  CREATE FUNCTION f_doble(x INT) RETURNS INT DETERMINISTIC RETURN x * 2;
  CREATE EVENT ev_demo ON SCHEDULE EVERY 1 DAY DO SELECT 1;
  CREATE DATABASE rtest_b CHARACTER SET utf8mb4; USE rtest_b;
  CREATE TABLE mesas (id INT PRIMARY KEY, nombre VARCHAR(40));
  INSERT INTO mesas SELECT seq, CONCAT('Mesa ', seq) FROM (SELECT (a.i + b.i * 10 + c.i * 100) AS seq FROM
    (SELECT 0 i UNION SELECT 1 UNION SELECT 2 UNION SELECT 3 UNION SELECT 4 UNION SELECT 5 UNION SELECT 6 UNION SELECT 7 UNION SELECT 8 UNION SELECT 9) a,
    (SELECT 0 i UNION SELECT 1 UNION SELECT 2 UNION SELECT 3 UNION SELECT 4 UNION SELECT 5 UNION SELECT 6 UNION SELECT 7 UNION SELECT 8 UNION SELECT 9) b,
    (SELECT 0 i UNION SELECT 1 UNION SELECT 2 UNION SELECT 3 UNION SELECT 4 UNION SELECT 5 UNION SELECT 6 UNION SELECT 7 UNION SELECT 8 UNION SELECT 9) c) x;
  CREATE DATABASE rtest_vacia CHARACTER SET utf8mb4; USE rtest_vacia;
  CREATE TABLE uno (id INT PRIMARY KEY); CREATE TABLE dos (id INT PRIMARY KEY, x VARCHAR(5));" || { echo "No pude armar las bases de prueba."; exit 2; }

escribir_cnf() { # <clave>
  printf '[client]\nuser=%s\npassword="%s"\nhost=127.0.0.1\nport=%s\nget-server-public-key=1\n' "$USUARIO" "$1" "$PUERTO" > "$CNF"; chmod 0600 "$CNF"
}
escribir_cnf "$CLAVE"

# --- un mysqldump falso, que se porta como el real salvo en lo que la prueba pida ---
cat > "$BIN/mysqldump-falso" <<'EOF'
#!/usr/bin/env bash
base="${@: -1}"
if [[ -n ${FALSO_SOLO:-} && $base != "$FALSO_SOLO" ]]; then exec mysqldump "$@"; fi
case "${FALSO_MODO:-}" in
  falla)    echo "mysqldump: Got error: 1045: Access denied for user (simulado)" >&2; exit 2 ;;
  sinDatos) exec mysqldump "$1" --no-data "${@:2}" ;;
  cortado)  mysqldump "$@" | grep -av '^-- Dump completed'; exit 0 ;;
  vacio)    printf -- '-- MySQL dump 10.13\n-- Dump completed on 2026-11-29\n'; exit 0 ;;
  lento)    sleep 6; exec mysqldump "$@" ;;
  *)        exec mysqldump "$@" ;;
esac
EOF
chmod +x "$BIN/mysqldump-falso"

correr() { # <salida-log> [variables…] -- [args…]   → corre el script con el entorno de prueba; devuelve su código
  local log=$1; shift
  local vars=()
  while [[ $# -gt 0 && $1 != -- ]]; do vars+=("$1"); shift; done
  [[ ${1:-} == -- ]] && shift
  env RESPALDO_DESTINO="$DEST" RESPALDO_CNF="$CNF" RESPALDO_GRUPO=grupo_que_no_existe RESPALDO_MYSQLDUMP="${RESPALDO_MYSQLDUMP_PRUEBA:-mysqldump}" "${vars[@]}" bash "$SCRIPT" "$@" > "$log" 2>&1
}
campo() { sed -n "s/^$1=//p" "$2" | head -n 1; }
linea_base() { awk -v b="$1" '$2 == b' "$DEST/ultimo/MANIFIESTO.txt"; }

echo "[1. Un respaldo normal]"
correr "$TRABAJO/l1.txt" RESPALDO_MYSQLDUMP=mysqldump -- ; COD=$?
paso "sale 0" test $COD -eq 0
paso "ESTADO.txt dice RESULTADO=OK con 3 bases" bash -c "[[ \$(sed -n 's/^RESULTADO=//p' '$DEST/ESTADO.txt') == OK && \$(sed -n 's/^BASES_OK=//p' '$DEST/ESTADO.txt') == 3 ]]"
paso "ULTIMO_REEMPLAZADO=SI y ULTIMA_COPIA_UTC con fecha" bash -c "grep -q '^ULTIMO_REEMPLAZADO=SI' '$DEST/ESTADO.txt' && grep -Eq '^ULTIMA_COPIA_UTC=20[0-9]{2}-' '$DEST/ESTADO.txt'"
paso "ultimo/ trae tres .sql.gz (las tres bases de la prueba)" bash -c "ls '$DEST/ultimo' | grep -c '\.sql\.gz$' | grep -qx 3"
paso "…y ninguno de las bases de sistema (mysql, sys, information_schema, performance_schema)" bash -c "! ls '$DEST/ultimo' | grep -Eq '^(mysql|sys|information_schema|performance_schema)\.'"
paso "el manifiesto trae FECHA_UTC, RESULTADO=OK y una línea OK por base, ordenadas" bash -c "m='$DEST/ultimo/MANIFIESTO.txt'; grep -Eq '^FECHA_UTC=20' \$m && grep -q '^RESULTADO=OK' \$m && [[ \$(awk '\$1==\"OK\"{print \$2}' \$m | tr '\n' ' ') == 'rtest_a rtest_b rtest_vacia ' ]]"
paso "cada línea dice archivo, bytes, tablas, inserts, sha256 y copia_de" bash -c "awk '\$1==\"OK\"' '$DEST/ultimo/MANIFIESTO.txt' | grep -Ec 'archivo=.*bytes=[0-9]+ tablas=[0-9]+ inserts=[0-9]+ sha256=[0-9a-f]{64} copia_de=20' | grep -qx 3"
paso "rtest_vacia (tablas sin filas) sale OK: sin INSERT no es sospechosa si no hay filas" bash -c "linea_base() { awk -v b=\"\$1\" '\$2 == b' '$DEST/ultimo/MANIFIESTO.txt'; }; linea_base rtest_vacia | grep -q '^OK' && linea_base rtest_vacia | grep -q 'tablas=2 inserts=0'"
paso "SHA256SUMS verifica con sha256sum -c" bash -c "cd '$DEST/ultimo' && sha256sum -c --quiet SHA256SUMS"
paso "permisos: carpeta 0750 y archivos 0640" bash -c "[[ \$(stat -c %a '$DEST/ultimo') == 750 && \$(stat -c %a '$DEST/ultimo/rtest_a.sql.gz') == 640 && \$(stat -c %a '$DEST/ESTADO.txt') == 644 ]]"
paso "sin restos: ni .tmp-* ni ultimo.anterior" bash -c "! ls -d '$DEST'/.tmp-* '$DEST/ultimo.anterior' 2>/dev/null | grep -q ."
paso "LA CLAVE no está en ningún archivo del destino ni en el log" bash -c "! grep -rqF -- '$CLAVE' '$DEST' '$TRABAJO/l1.txt'"
paso "un solo cerrojo y nada más suelto en el destino" bash -c "[[ \$(ls -A '$DEST' | LC_ALL=C sort | tr '\n' ' ') == '.bloqueo ESTADO.txt ultimo ' ]]"

echo "[2. El volcado RESTAURA igual]"
"${MY[@]}" -e "DROP DATABASE IF EXISTS rtest_a_rest; CREATE DATABASE rtest_a_rest CHARACTER SET utf8mb4; DROP DATABASE IF EXISTS rtest_b_rest; CREATE DATABASE rtest_b_rest CHARACTER SET utf8mb4;"
gzip -dc "$DEST/ultimo/rtest_a.sql.gz" | "${MY[@]}" --default-character-set=utf8mb4 rtest_a_rest 2>"$TRABAJO/rest_a.err"; RA=$?
gzip -dc "$DEST/ultimo/rtest_b.sql.gz" | "${MY[@]}" --default-character-set=utf8mb4 rtest_b_rest 2>"$TRABAJO/rest_b.err"; RB=$?
paso "se restauran las dos bases sin error" test $RA -eq 0 -a $RB -eq 0
comparar() { # <consulta con {B} como base>
  local a b; a=$("${MY[@]}" --default-character-set=utf8mb4 -N -B -e "${1//\{B\}/rtest_a}"); b=$("${MY[@]}" --default-character-set=utf8mb4 -N -B -e "${1//\{B\}/rtest_a_rest}"); [[ -n $a && $a == "$b" ]]
}
paso "texto utf8mb4 (ñ, tildes, emoji) idéntico" comparar "SELECT id, nombre FROM {B}.territorios ORDER BY id"
paso "geometría idéntica (ST_AsText)" comparar "SELECT id, ST_AsText(punto), ST_SRID(punto) FROM {B}.territorios ORDER BY id"
paso "binarios idénticos (HEX), incluido el NULL" comparar "SELECT id, HEX(foto), foto IS NULL FROM {B}.territorios ORDER BY id"
paso "texto con saltos de línea, comillas y barras idéntico" comparar "SELECT id, HEX(txt) FROM {B}.bitacora"
paso "filas de votos, con lo que calculó el disparador (el NULL quedó en 0)" comparar "SELECT id, t, n FROM {B}.votos ORDER BY id"
paso "la vista v_resumen sale igual" comparar "SELECT t, c FROM {B}.v_resumen ORDER BY t"
paso "el disparador tg_votos existe y funciona en la restaurada" bash -c "${MY[*]} -N -B -e \"INSERT INTO rtest_a_rest.votos (t, n) VALUES (9, NULL); SELECT n FROM rtest_a_rest.votos WHERE t = 9\" | grep -qx 0"
paso "la función f_doble existe y funciona en la restaurada" bash -c "${MY[*]} -N -B -e 'SELECT rtest_a_rest.f_doble(21)' | grep -qx 42"
paso "el evento ev_demo existe en la restaurada" bash -c "${MY[*]} -N -B -e \"SELECT COUNT(*) FROM information_schema.EVENTS WHERE EVENT_SCHEMA = 'rtest_a_rest' AND EVENT_NAME = 'ev_demo'\" | grep -qx 1"
paso "rtest_b (1000 filas) restaura completa" bash -c "${MY[*]} -N -B -e 'SELECT COUNT(*), MAX(id) FROM rtest_b_rest.mesas' | grep -qx '1000.999'"

# Las restauradas ya cumplieron: se sueltan, o las siguientes corridas las respaldarían como dos bases más.
"${MY[@]}" -e "DROP DATABASE IF EXISTS rtest_a_rest; DROP DATABASE IF EXISTS rtest_b_rest;"

echo "[3. --simular no escribe nada]"
rm -rf "$TRABAJO/destino-sim"
env RESPALDO_DESTINO="$TRABAJO/destino-sim" RESPALDO_CNF="$CNF" RESPALDO_GRUPO=grupo_que_no_existe bash "$SCRIPT" --simular > "$TRABAJO/l3.txt" 2>&1; COD=$?
paso "sale 0" test $COD -eq 0
paso "NO creó ni el destino" test ! -e "$TRABAJO/destino-sim"
paso "lista las bases y dice «SIMULACIÓN»" bash -c "grep -q 'SIMULACIÓN' '$TRABAJO/l3.txt' && grep -q 'rtest_a' '$TRABAJO/l3.txt' && grep -q 'rtest_b' '$TRABAJO/l3.txt' && ! grep -qE '^\s+(mysql|sys) ' '$TRABAJO/l3.txt'"
paso "avisa que el grupo de lectura no existe" grep -q "grupo_que_no_existe" "$TRABAJO/l3.txt"

echo "[4. Credenciales: se niega]"
chmod 0644 "$CNF"
correr "$TRABAJO/l4a.txt" -- ; COD=$?
paso "con el archivo legible por otros: sale 2 y lo dice" bash -c "[[ $COD == 2 ]] && grep -q 'modo 0600' '$TRABAJO/l4a.txt'"
chmod 0600 "$CNF"
escribir_cnf "clave_mala"
correr "$TRABAJO/l4b.txt" -- ; COD=$?
paso "con la clave mala: sale 2 y no escribe nada nuevo" bash -c "[[ $COD == 2 ]] && grep -q 'No pude entrar a MySQL' '$TRABAJO/l4b.txt'"
paso "…y la clave mala no aparece en el log" bash -c "! grep -qF 'clave_mala' '$TRABAJO/l4b.txt'"
escribir_cnf "$CLAVE"
FECHA1=$(campo FECHA_UTC "$DEST/ultimo/MANIFIESTO.txt")

echo "[5. Dos corridas a la vez]"
sleep 1
RESPALDO_MYSQLDUMP_PRUEBA="$BIN/mysqldump-falso" correr "$TRABAJO/l5a.txt" FALSO_MODO=lento FALSO_SOLO=rtest_a -- &
PID5=$!
sleep 2
correr "$TRABAJO/l5b.txt" -- ; COD=$?
paso "la segunda se niega (sale 2, «otra corrida en curso»)" bash -c "[[ $COD == 2 ]] && grep -q 'otra corrida' '$TRABAJO/l5b.txt'"
wait $PID5; COD=$?
paso "la primera termina bien" test $COD -eq 0
paso "y el manifiesto es el de la primera (fecha nueva)" bash -c "[[ \$(sed -n 's/^FECHA_UTC=//p' '$DEST/ultimo/MANIFIESTO.txt') != '$FECHA1' ]]"
FECHA2=$(campo FECHA_UTC "$DEST/ultimo/MANIFIESTO.txt")
SHA_B2=$(sha256sum "$DEST/ultimo/rtest_b.sql.gz" | cut -d' ' -f1)

echo "[6. Una base falla: el resto sale y se conserva la copia de anoche]"
sleep 1
RESPALDO_MYSQLDUMP_PRUEBA="$BIN/mysqldump-falso" correr "$TRABAJO/l6.txt" FALSO_MODO=falla FALSO_SOLO=rtest_b -- ; COD=$?
paso "sale 1" test $COD -eq 1
FECHA3=$(campo FECHA_UTC "$DEST/ultimo/MANIFIESTO.txt")
paso "RESULTADO=FALLA, 2 bases OK y 1 FALLA" bash -c "m='$DEST/ultimo/MANIFIESTO.txt'; grep -q '^RESULTADO=FALLA' \$m && grep -q '^BASES_OK=2' \$m && grep -q '^BASES_FALLA=1' \$m"
paso "la FALLA dice el motivo y que conserva la copia anterior" bash -c "awk '\$2==\"rtest_b\"' '$DEST/ultimo/MANIFIESTO.txt' | grep -q '^FALLA.*Access denied.*conserva=SI.*copia_de=$FECHA2'"
paso "las otras dos son copias NUEVAS (copia_de = esta corrida)" bash -c "awk '\$1==\"OK\"' '$DEST/ultimo/MANIFIESTO.txt' | grep -c 'copia_de=$FECHA3' | grep -qx 2"
paso "de rtest_b quedó el MISMO archivo de anoche (mismo sha256), y las sumas lo incluyen" bash -c "[[ \$(sha256sum '$DEST/ultimo/rtest_b.sql.gz' | cut -d' ' -f1) == '$SHA_B2' ]] && grep -q '$SHA_B2' '$DEST/ultimo/SHA256SUMS'"
paso "SHA256SUMS sigue verificando (incluye la conservada)" bash -c "cd '$DEST/ultimo' && sha256sum -c --quiet SHA256SUMS"
paso "ESTADO.txt: RESULTADO=FALLA y ULTIMO_REEMPLAZADO=SI" bash -c "grep -q '^RESULTADO=FALLA' '$DEST/ESTADO.txt' && grep -q '^ULTIMO_REEMPLAZADO=SI' '$DEST/ESTADO.txt'"
paso "el log dice cuál falló" grep -q "FALLA  rtest_b" "$TRABAJO/l6.txt"
sleep 1
RESPALDO_MYSQLDUMP_PRUEBA="$BIN/mysqldump-falso" correr "$TRABAJO/l6b.txt" FALSO_MODO=falla FALSO_SOLO=rtest_b -- ; COD=$?
paso "una SEGUNDA noche seguida fallando conserva la MISMA copia (la fecha original, no la de la noche fallida)" bash -c "awk '\$2==\"rtest_b\"' '$DEST/ultimo/MANIFIESTO.txt' | grep -q 'conserva=SI.*copia_de=$FECHA2'"

echo "[7. Volcados que parecen buenos y no lo son]"
for modo in sinDatos cortado vacio; do
  sleep 1
  RESPALDO_MYSQLDUMP_PRUEBA="$BIN/mysqldump-falso" correr "$TRABAJO/l7-$modo.txt" FALSO_MODO=$modo FALSO_SOLO=rtest_a -- ; COD=$?
  case $modo in
    sinDatos) esperado='no trae ni un INSERT' ;;
    cortado)  esperado='no termina en' ;;
    vacio)    esperado='CREATE TABLE y la base tiene' ;;
  esac
  paso "$modo: rtest_a queda FALLA («$esperado») y sale 1" bash -c "[[ $COD == 1 ]] && awk '\$2==\"rtest_a\"' '$DEST/ultimo/MANIFIESTO.txt' | grep -q '^FALLA.*$esperado'"
done
paso "el volcado de encabezado SIN DATOS (la trampa del --no-tablespaces) no entra como OK" bash -c "! awk '\$1==\"OK\"' '$DEST/ultimo/MANIFIESTO.txt' | grep -q 'rtest_a'"
paso "y el resto de las bases sigue OK" bash -c "awk '\$1==\"OK\"{print \$2}' '$DEST/ultimo/MANIFIESTO.txt' | sort | tr '\n' ' ' | grep -q 'rtest_b rtest_vacia'"

echo "[8. Plazo vencido]"
sleep 1
RESPALDO_MYSQLDUMP_PRUEBA="$BIN/mysqldump-falso" correr "$TRABAJO/l8.txt" FALSO_MODO=lento FALSO_SOLO=rtest_b RESPALDO_PLAZO=1s -- ; COD=$?
paso "una base que pasa del plazo es FALLA «venció el plazo» y las demás salen" bash -c "[[ $COD == 1 ]] && awk '\$2==\"rtest_b\"' '$DEST/ultimo/MANIFIESTO.txt' | grep -q 'venció el plazo de 1s'"

echo "[9. FALLAN TODAS: «ultimo» no se toca]"
sleep 1
ANTES=$(sha256sum "$DEST/ultimo/MANIFIESTO.txt" "$DEST/ultimo/SHA256SUMS" | cut -d' ' -f1 | tr '\n' ' ')
FECHA_ANTES=$(campo FECHA_UTC "$DEST/ultimo/MANIFIESTO.txt")
RESPALDO_MYSQLDUMP_PRUEBA="$BIN/mysqldump-falso" correr "$TRABAJO/l9.txt" FALSO_MODO=falla -- ; COD=$?
paso "sale 1 y dice que ninguna salió bien" bash -c "[[ $COD == 1 ]] && grep -q 'NINGUNA base salió bien' '$TRABAJO/l9.txt'"
paso "el manifiesto y las sumas de «ultimo» quedaron intactos" bash -c "[[ \$(sha256sum '$DEST/ultimo/MANIFIESTO.txt' '$DEST/ultimo/SHA256SUMS' | cut -d' ' -f1 | tr '\n' ' ') == '$ANTES' ]]"
paso "ESTADO.txt SÍ avisa: FALLA, ULTIMO_REEMPLAZADO=NO y la fecha de la última copia buena" bash -c "grep -q '^RESULTADO=FALLA' '$DEST/ESTADO.txt' && grep -q '^ULTIMO_REEMPLAZADO=NO' '$DEST/ESTADO.txt' && grep -q '^ULTIMA_COPIA_UTC=$FECHA_ANTES' '$DEST/ESTADO.txt'"
paso "no quedaron carpetas a medias" bash -c "! ls -d '$DEST'/.tmp-* 2>/dev/null | grep -q ."

echo "[10. Restos de una corrida que se cortó]"
sleep 1
mv "$DEST/ultimo" "$DEST/ultimo.anterior"; mkdir -p "$DEST/.tmp-viejo/hueco"
correr "$TRABAJO/l10.txt" -- ; COD=$?
paso "sale 0, quita el .tmp- viejo y no deja ultimo.anterior" bash -c "[[ $COD == 0 ]] && [[ ! -e '$DEST/.tmp-viejo' && ! -e '$DEST/ultimo.anterior' && -f '$DEST/ultimo/MANIFIESTO.txt' ]]"
paso "dice que se encontró una corrida cortada" grep -q "Quito los restos" "$TRABAJO/l10.txt"

echo "[11. Exclusiones y nombres raros]"
sleep 1
correr "$TRABAJO/l11.txt" RESPALDO_EXCLUIR="rtest_vacia rtest_b" -- ; COD=$?
paso "RESPALDO_EXCLUIR deja fuera lo pedido" bash -c "[[ $COD == 0 ]] && [[ \$(awk '\$1==\"OK\"{print \$2}' '$DEST/ultimo/MANIFIESTO.txt' | tr '\n' ' ') == 'rtest_a ' ]]"
"${MY[@]}" -e 'CREATE DATABASE `rtest_ra ro`; CREATE TABLE `rtest_ra ro`.t (id INT);'
sleep 1
correr "$TRABAJO/l11b.txt" RESPALDO_SOLO="rtest_a rtest_ra ro" -- ; COD=$?
"${MY[@]}" -e 'DROP DATABASE `rtest_ra ro`;'
paso "una base con espacio en el nombre no se esconde: sale como FALLA con su motivo" bash -c "[[ $COD == 1 ]] && grep -q 'caracteres que no se admiten' '$TRABAJO/l11b.txt'"
correr "$TRABAJO/l11c.txt" RESPALDO_SOLO="rtest_inexistente" -- ; COD=$?
paso "RESPALDO_SOLO con un nombre que no existe: sale 1 y lo dice" bash -c "[[ $COD == 1 ]] && grep -q 'No hay ninguna base' '$TRABAJO/l11c.txt'"

echo "[12. Disco insuficiente]"
sleep 1
printf '#!/usr/bin/env bash\nprintf "Avail\\n1\\n"\n' > "$BIN/df"; chmod +x "$BIN/df"
ANTES=$(sha256sum "$DEST/ultimo/MANIFIESTO.txt" | cut -d' ' -f1)
env PATH="$BIN:$PATH" RESPALDO_DESTINO="$DEST" RESPALDO_CNF="$CNF" RESPALDO_GRUPO=x bash "$SCRIPT" > "$TRABAJO/l12.txt" 2>&1; COD=$?
paso "sale 3, lo dice, y «ultimo» no se toca" bash -c "[[ $COD == 3 ]] && grep -q 'DISCO INSUFICIENTE' '$TRABAJO/l12.txt' && [[ \$(sha256sum '$DEST/ultimo/MANIFIESTO.txt' | cut -d' ' -f1) == '$ANTES' ]]"
paso "y ESTADO.txt lo anota (FALLA, nota «disco insuficiente»)" bash -c "grep -q '^RESULTADO=FALLA' '$DEST/ESTADO.txt' && grep -q 'NOTA=disco insuficiente' '$DEST/ESTADO.txt'"

echo "[13. La defensa de root: archivo_seguro]"
# shellcheck disable=SC1090
source "$SCRIPT"
YO=$(id -u); T="$TRABAJO/seg"; mkdir -p "$T"
: > "$T/a"; chmod 0640 "$T/a"; : > "$T/b"; chmod 0664 "$T/b"; : > "$T/c"; chmod 0620 "$T/c"; : > "$T/d"; chmod 0600 "$T/d"; mkdir -m 0775 "$T/dir_abierta"; mkdir -m 0755 "$T/dir_cerrada"
paso "0640 de este usuario: seguro" archivo_seguro "$T/a" "$YO"
paso "0664 (grupo escribe): NO seguro" bash -c "! (source '$SCRIPT'; archivo_seguro '$T/b' $YO)"
paso "0620 (grupo escribe): NO seguro" bash -c "! (source '$SCRIPT'; archivo_seguro '$T/c' $YO)"
paso "de otro dueño: NO seguro" bash -c "! (source '$SCRIPT'; archivo_seguro '$T/a' 0)"
paso "carpeta 0775: NO segura; 0755: segura" bash -c "source '$SCRIPT'; ! archivo_seguro '$T/dir_abierta' $YO && archivo_seguro '$T/dir_cerrada' $YO"
paso "credenciales (estricto): 0600 sí; 0640 no" bash -c "source '$SCRIPT'; archivo_seguro '$T/d' $YO estricto && ! archivo_seguro '$T/a' $YO estricto"
paso "un archivo que no existe: NO seguro" bash -c "! (source '$SCRIPT'; archivo_seguro '$T/no_existe' $YO)"
# La misma lógica que corre como root (script_de_confianza 0), con el uid de quien corre la prueba:
mkdir -m 0750 "$T/c_ok" "$T/c_ajena_g" ; chmod 0775 "$T/c_ajena_g"; mkdir -m 0750 "$T/c_ajeno_arch"
cp "$SCRIPT" "$T/c_ok/s.sh"; chmod 0750 "$T/c_ok/s.sh"
cp "$SCRIPT" "$T/c_ajena_g/s.sh"; chmod 0750 "$T/c_ajena_g/s.sh"
cp "$SCRIPT" "$T/c_ajeno_arch/s.sh"; chmod 0770 "$T/c_ajeno_arch/s.sh"
paso "script 0750 en carpeta 0750 del mismo dueño: de confianza" bash -c "source '$SCRIPT'; script_de_confianza $YO '$T/c_ok/s.sh'"
paso "script 0750 pero en una carpeta que otro puede escribir (0775): NO (podrían cambiarlo de sitio)" bash -c "source '$SCRIPT'; ! script_de_confianza $YO '$T/c_ajena_g/s.sh'"
paso "script 0770 (el grupo lo edita) en carpeta cerrada: NO" bash -c "source '$SCRIPT'; ! script_de_confianza $YO '$T/c_ajeno_arch/s.sh'"
paso "un enlace simbólico se resuelve: apunta a una carpeta abierta, NO" bash -c "ln -s '$T/c_ajena_g/s.sh' '$T/c_ok/enlace.sh'; source '$SCRIPT'; ! script_de_confianza $YO '$T/c_ok/enlace.sh'"
paso "como si fuera root (uid 0) el script de este usuario NO es de confianza" bash -c "source '$SCRIPT'; ! script_de_confianza 0 '$T/c_ok/s.sh'"

echo
if (( FALLOS == 0 )); then echo "TODO BIEN"; exit 0; else echo "$FALLOS COMPROBACIÓN(ES) FALLIDA(S)"; exit 1; fi
