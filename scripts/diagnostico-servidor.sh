#!/usr/bin/env bash
# scripts/diagnostico-servidor.sh — ORDEN 155 · SOLO LECTURA.
#
# ¿Qué llena el disco del servidor y por qué una campaña (c001-2027) marca miles de reinicios en PM2?
#
# SE CORRE UNA VEZ, COMO ROOT, EN EL SERVIDOR (como otra cuenta funciona, pero solo ve lo suyo):
#   bash scripts/diagnostico-servidor.sh              # pide la clave de root de MySQL; Enter la salta
#   bash scripts/diagnostico-servidor.sh --sin-mysql  # no la pide
# El informe sale por pantalla Y se guarda en /home/gariasappelectoral/orden155/diagnostico-<fecha>.txt
# (legible por esa cuenta). Tarda unos minutos: los recorridos de disco van con nice e ionice.
#
# QUÉ NO HACE, y es lo que importa:
#   - No borra, mueve, trunca ni reescribe nada. No reinicia, recarga, vacía ni detiene ningún proceso
#     (ni de PM2 ni de systemd). No toca la configuración de nadie. Solo ejecuta órdenes de lectura:
#     df, du, ls, find, stat, grep, tail, journalctl, dmesg, crontab -l, systemctl list-*, snap list,
#     pm2 jlist (consulta al demonio ya vivo; si no hay demonio vivo NO se pregunta, para no arrancar uno)
#     y SELECT/SHOW en MySQL dentro de una transacción de solo lectura.
#   - Lo único que escribe es SU archivo de informe (y crea la carpeta que lo contiene, si falta).
#   - La clave de MySQL se lee con read -s UNA vez, no va en la línea de comandos, no se imprime y no se
#     guarda: viaja solo en MYSQL_PWD del proceso mysql de cada consulta.
#   - Las líneas de crontabs y de logs que parezcan una credencial se OCULTAN antes de mostrarlas.
#   - Del .env de nadie se lee ningún valor: solo si hay o no una clave DB_PASSWORD (conteo).
#
# Variable opcional: DIAG_DIR=/otra/carpeta  cambia la carpeta del informe (para pruebas).

set -u
export LC_ALL=C

DIR_INFORME="${DIAG_DIR:-/home/gariasappelectoral/orden155}"
FECHA="$(date +%F_%H%M%S)"
INFORME="$DIR_INFORME/diagnostico-$FECHA.txt"
SOY_ROOT=0; [ "$(id -u)" -eq 0 ] && SOY_ROOT=1
USO_MYSQL=1; [ "${1:-}" = "--sin-mysql" ] && USO_MYSQL=0

# --- la clave de MySQL, una sola vez, antes de abrir el informe (así el prompt no queda escrito en él) ---
CLAVE_MYSQL=""
if [ "$SOY_ROOT" -eq 1 ] && [ "$USO_MYSQL" -eq 1 ] && [ -t 0 ]; then
  read -rsp "Clave de root de MySQL (Enter para saltar la parte de MySQL): " CLAVE_MYSQL; echo
fi

mkdir -p "$DIR_INFORME" 2>/dev/null || { echo "No pude crear $DIR_INFORME"; exit 1; }
if [ "$SOY_ROOT" -eq 1 ]; then
  chown --reference=/home/gariasappelectoral "$DIR_INFORME" 2>/dev/null
  chmod 750 "$DIR_INFORME" 2>/dev/null
fi
: > "$INFORME" || { echo "No pude crear $INFORME"; exit 1; }
chmod 640 "$INFORME" 2>/dev/null

# ---------------------------------------------------------------------------------------------------
sec()  { printf '\n\n################ %s ################\n' "$*"; }
sub()  { printf '\n--- %s\n' "$*"; }
nota() { printf '   %s\n' "$*"; }
liviano() { local t="$1"; shift; timeout "$t" nice -n 19 ionice -c3 "$@"; }   # liviano <segundos> <orden...>

# Líneas que parecen una credencial: se ocultan (y se cuenta cuántas) en todo volcado de texto de terceros.
PARECE='pass(word|wd)?|contrase|secret|token|api[_-]?key|authorization|bearer|credencial|mysql_pwd|db_(user|pass)|private key|-----BEGIN|x-[a-z-]*secret'
sano() {
  local t n
  t="$(cat)"
  [ -z "$t" ] && return 0
  n="$(printf '%s\n' "$t" | grep -aciE "$PARECE")"
  printf '%s\n' "$t" | grep -aviE "$PARECE" | cut -c1-260
  [ "${n:-0}" -gt 0 ] && nota "($n línea(s) ocultas por parecer credenciales)"
  return 0
}
vivo_pid() { [[ "${1:-}" =~ ^[0-9]+$ ]] && [ -d "/proc/$1" ]; }
declare -A VISTO=()
ya_visto() { local r; r="$(readlink -f "$1" 2>/dev/null)"; [ -z "$r" ] && r="$1"; [ -n "${VISTO[$r]:-}" ] && return 0; VISTO[$r]=1; return 1; }
humano() { numfmt --to=iec --suffix=B "$1" 2>/dev/null || echo "$1 B"; }

mq() {   # una consulta de SOLO LECTURA a MySQL (TCP: por socket, root entra como otra cuenta)
  MYSQL_PWD="$CLAVE_MYSQL" mysql -h 127.0.0.1 -P 3306 -u root --get-server-public-key --batch \
    -e "SET SESSION TRANSACTION READ ONLY; $1" 2>&1 | grep -av 'Using a password' | head -${2:-80}
}

PY_TABLA=$(cat <<'PY'
import sys, json, time
cuenta = sys.argv[1]
raw = sys.stdin.read(); i = raw.find('[')
try:
    lista = json.loads(raw[i:]) if i >= 0 else []
except Exception as e:
    print('   (no pude leer el JSON de pm2: %s)' % e); sys.exit(0)
ahora = time.time() * 1000
def dur(ms):
    if ms is None or ms < 0: return '-'
    s = int(ms // 1000); d, s = divmod(s, 86400); h, s = divmod(s, 3600); m, s = divmod(s, 60)
    return (str(d) + 'd' if d else '') + (str(h) + 'h' if (h or d) else '') + str(m) + 'm'
def fecha(ms):
    return time.strftime('%Y-%m-%d %H:%M', time.gmtime(ms / 1000)) if ms else '?'
if not lista: print('   (PM2 no tiene procesos en esta cuenta)')
else:
    print('   %-26s %-8s %9s %7s %10s %10s %7s %9s %-5s %-5s %-7s' % ('proceso', 'estado', 'restarts', 'inest.', 'uptime', 'desde_ult_inicio', 'MB', 'max_mem', 'watch', 'auto', 'modo'))
for p in lista:
    e = p.get('pm2_env') or {}; mon = p.get('monit') or {}
    creado = e.get('created_at') or 0
    edad = (ahora - creado) if creado else None
    rt = e.get('restart_time') or 0
    up = (ahora - e['pm_uptime']) if (e.get('pm_uptime') and e.get('status') == 'online') else None
    maxm = e.get('max_memory_restart')
    print('   %-26s %-8s %9s %7s %10s %10s %7s %9s %-5s %-5s %-7s' % (
        str(p.get('name'))[:26], e.get('status'), rt, e.get('unstable_restarts', 0), dur(up), dur(edad),
        ('%.0f' % ((mon.get('memory') or 0) / 1048576.0)),
        ('%.0fM' % (maxm / 1048576.0)) if isinstance(maxm, (int, float)) else str(maxm or '-'),
        str(e.get('watch')), str(e.get('autorestart')), str(e.get('exec_mode'))[:7]))
    print('        ruta: %s   | último (re)inicio en PM2: %s UTC   | pid: %s' % (e.get('pm_exec_path'), fecha(creado), p.get('pid')))
    print('@@RES|%s|%s|%s|%s|%s|%s' % (cuenta, p.get('name'), rt, e.get('unstable_restarts', 0), e.get('status'), fecha(creado)[:10]))
    print('@@LOG|%s|%s|%s|%s|%s' % (cuenta, p.get('name'), e.get('pm_err_log_path') or '', e.get('pm_out_log_path') or '', e.get('pm_exec_path') or ''))
PY
)

RESUMEN_PM2=""
REGISTRO_LOGS=""

# ===================================================================================================
principal() {
  echo "ORDEN 155 · diagnóstico de servidor, SOLO LECTURA"
  echo "Fecha: $(date -u '+%F %T') UTC   Equipo: $(hostname)   Ejecutado por: $(id -un) (uid $(id -u))"
  if [ "$SOY_ROOT" -eq 0 ]; then
    nota "AVISO: no es root. Solo se ve lo que esta cuenta alcanza; lo demás sale como «sin acceso». El informe real se corre como root."
  fi
  [ -z "$CLAVE_MYSQL" ] && nota "MySQL: sin clave (no se pidió o se dejó vacía): se salta la parte de consultas; sí se miden los archivos del datadir."
  echo "Informe: $INFORME"
  sub "Contexto"; uptime; free -h; nota "CPUs: $(nproc)"
  sub "Los 8 procesos que más memoria usan (sin su línea de comandos)"
  ps -eo user:18,pid,rss,etime,comm --sort=-rss 2>/dev/null | head -9

  # ----------------------------------------------------------------------------------------------- DISCO
  sec "DISCO"
  sub "df -h"; df -h -x tmpfs -x devtmpfs -x squashfs 2>&1
  sub "df -i (inodos)"; df -i -x tmpfs -x devtmpfs -x squashfs 2>&1

  sub "Las 25 carpetas más pesadas de / (du -x, profundidad 3)"
  liviano 900 du -xh --max-depth=3 / 2>/dev/null | sort -h | tail -25
  sub "Las 25 más pesadas de /home (profundidad 3)"
  liviano 900 du -xh --max-depth=3 /home 2>/dev/null | sort -h | tail -25

  sub "Registros del sistema: journal de systemd, /var/log, /tmp, apt"
  journalctl --disk-usage 2>&1
  du -sh /var/log/journal /run/log/journal 2>/dev/null
  nota "/var/log, lo más pesado:"; liviano 300 du -xh --max-depth=2 /var/log 2>/dev/null | sort -h | tail -15
  nota "archivos sueltos más grandes de /var/log:"; ls -lhS /var/log 2>/dev/null | head -8
  nota "/tmp, lo más pesado:"; liviano 300 du -xh --max-depth=2 /tmp /var/tmp 2>/dev/null | sort -h | tail -12
  nota "caché de apt:"; du -sh /var/cache/apt /var/lib/apt/lists 2>/dev/null

  sub "snap: revisiones desactivadas (cada una ocupa su imagen entera)"
  if command -v snap >/dev/null 2>&1; then
    snap list --all 2>&1 | awk 'NR==1 || /disabled/'
    nota "tamaño de /var/lib/snapd/snaps: $(du -sh /var/lib/snapd/snaps 2>/dev/null | cut -f1)"
    nota "revisiones que snap conserva (refresh.retain): $(snap get system refresh.retain 2>&1 | tail -1)"
  else nota "(snap no está instalado)"; fi

  sub "Logs de PM2 de cada cuenta (~/.pm2/logs) y si hay pm2-logrotate"
  local h u
  for h in /root /home/*; do
    u="$(basename "$h")"; [ "$h" = /root ] && u=root
    if [ ! -x "$h" ]; then [ "$h" != /root ] && nota "$u: sin acceso a $h"; continue; fi
    [ -d "$h/.pm2" ] || continue
    local rot="NO"
    ls -d "$h/.pm2/modules/pm2-logrotate" "$h/.pm2/node_modules/pm2-logrotate" >/dev/null 2>&1 && rot="SÍ"
    printf '   %-30s logs: %-8s  pm2-logrotate: %s   (módulos en %s)\n' "$u" "$(du -sh "$h/.pm2/logs" 2>/dev/null | cut -f1)" "$rot" \
      "$(ls "$h/.pm2/modules" 2>/dev/null | tr '\n' ' ')"
    ls -lhS "$h/.pm2/logs" 2>/dev/null | sed -n '2,4p' | sed 's/^/        /'
  done

  sub "MySQL: bases, datadir, binlogs"
  local DATADIR=""
  DATADIR="$(my_print_defaults mysqld 2>/dev/null | sed -n 's/^--datadir=//p' | tail -1)"
  [ -z "$DATADIR" ] && DATADIR=/home/mysql
  nota "datadir (por configuración o por omisión): $DATADIR"
  if [ -r "$DATADIR" ]; then nota "tamaño del datadir: $(liviano 300 du -sh "$DATADIR" 2>/dev/null | cut -f1)"; else nota "tamaño del datadir: sin acceso (hay que ser root)"; fi
  nota "lo más pesado dentro del datadir:"; ls -lhS "$DATADIR" 2>/dev/null | head -12
  nota "binlogs en disco (binlog.*):"
  ls -l --time-style=long-iso "$DATADIR"/binlog.* "$DATADIR"/mysql-bin.* 2>/dev/null | awk '{s+=$5; n++} END {if (n) printf "   %d archivo(s), %.1f MB en total\n", n, s/1048576; else print "   (no hay binlog.* legibles)"}'
  ls -l --time-style=long-iso "$DATADIR"/binlog.0* 2>/dev/null | sed -n '1p;$p' | awk '{print "   " $6, $7, $8}'
  nota "configuración de binlog / expiración en /etc:"
  grep -rnEi 'binlog|expire_logs|log[_-]bin|skip[_-]log' /etc/mysql /etc/my.cnf /etc/my.cnf.d 2>/dev/null | grep -v ':\s*#' | head -12 | sano
  if [ -n "$CLAVE_MYSQL" ]; then
    nota "versión: $(mq 'SELECT VERSION()' | tail -1)"
    sub "Tamaño de cada base (datos + índices, MB)"
    mq "SELECT table_schema AS base, ROUND(SUM(data_length+index_length)/1048576,1) AS MB, ROUND(SUM(data_free)/1048576,1) AS libre_recuperable_MB, COUNT(*) AS tablas FROM information_schema.TABLES GROUP BY table_schema ORDER BY MB DESC" 40
    sub "Las 15 tablas más pesadas"
    mq "SELECT table_schema AS base, table_name AS tabla, ROUND((data_length+index_length)/1048576,1) AS MB, ROUND(data_free/1048576,1) AS libre_MB, table_rows AS filas FROM information_schema.TABLES ORDER BY (data_length+index_length) DESC LIMIT 15" 20
    sub "Variables de binlog y registros"
    mq "SHOW VARIABLES WHERE Variable_name IN ('log_bin','log_bin_basename','binlog_expire_logs_seconds','binlog_expire_logs_auto_purge','max_binlog_size','binlog_format','innodb_redo_log_capacity','general_log','slow_query_log','log_error','innodb_file_per_table','datadir')" 20
    sub "SHOW BINARY LOGS"
    mq "SHOW BINARY LOGS" 400 | awk 'NR==1 {print "   " $0; next} {s+=$2; n++; if (n<=5) print "   " $0; ult=$0} END {if (n>5) print "   ... (" n-5 " más); último: " ult; printf "   TOTAL binlogs: %.1f MB en %d archivo(s)\n", s/1048576, n}'
  fi

  sub "Respaldos: carpetas backups/ de cada campaña, /root/respaldos-*"
  local d
  VISTO=()
  for d in /home/*/htdocs/*/backups /home/*/backups /root/respaldos-*; do
    [ -d "$d" ] || continue
    ya_visto "$d" && continue
    printf '   %-12s %s   (último cambio %s)\n' "$(du -sh "$d" 2>/dev/null | cut -f1)" "$d" "$(find "$d" -xdev -type f -printf '%TY-%Tm-%Td\n' 2>/dev/null | sort | tail -1)"
  done
  nota "los 30 volcados / zips / tar más grandes (>5 MB) de /home y /root (tamaño, fecha, dueño, ruta):"
  liviano 600 find /home /root -xdev \( -name node_modules -o -name .git \) -prune -o -type f \
    \( -name '*.sql' -o -name '*.sql.gz' -o -name '*.dump' -o -name '*.zip' -o -name '*.tar' -o -name '*.tar.gz' -o -name '*.tgz' \) \
    -size +5M -printf '%s\t%TY-%Tm-%Td\t%u\t%p\n' 2>/dev/null | sort -rn | head -30 | while IFS=$'\t' read -r tam fec dueno ruta; do
      printf '   %9s  %s  %-22s %s\n' "$(humano "$tam")" "$fec" "$dueno" "$ruta"
    done

  sub "Copias viejas sospechosas"
  local c cu newest nenv npass vivos
  for c in /home/shhcampanadepruebamunicipal /home/usercampanadeprueba /home/usercampanadepruebamunicipal; do
    cu="$(basename "$c")"
    if [ ! -e "$c" ]; then nota "$cu: no existe"; continue; fi
    if [ ! -x "$c" ]; then nota "$cu: sin acceso"; continue; fi
    newest="$(find "$c" -xdev -type f -printf '%TY-%Tm-%Td\n' 2>/dev/null | sort | tail -1)"
    nenv="$(find "$c" -xdev -maxdepth 5 -name '.env*' -not -name '.env.example' -type f 2>/dev/null | wc -l)"
    npass="$(find "$c" -xdev -maxdepth 5 -name '.env*' -not -name '.env.example' -type f -exec grep -lE '^DB_PASSWORD=' {} + 2>/dev/null | wc -l)"
    vivos="$(pgrep -u "$cu" -c node 2>/dev/null)"; vivos="${vivos:-0}"
    printf '   %-32s %-8s último cambio: %s   .env: %s archivo(s), %s con DB_PASSWORD   procesos node vivos de esa cuenta: %s   demonio PM2: %s\n' \
      "$cu" "$(liviano 300 du -sh "$c" 2>/dev/null | cut -f1)" "${newest:-?}" "$nenv" "$npass" "$vivos" \
      "$( [ -f "$c/.pm2/pm2.pid" ] && vivo_pid "$(cat "$c/.pm2/pm2.pid" 2>/dev/null)" && echo vivo || echo no )"
  done

  sub "Zips de parches y node_modules repetidos"
  VISTO=()
  for d in /home/*/htdocs/*/parches; do [ -d "$d" ] && ! ya_visto "$d" && printf '   %-8s %s  (%s archivos)\n' "$(du -sh "$d" 2>/dev/null | cut -f1)" "$d" "$(ls "$d" 2>/dev/null | wc -l)"; done
  nota "node_modules (todas las copias de /home): $(liviano 600 find /home -xdev -type d -name node_modules -prune -print0 2>/dev/null | xargs -0 -r du -sk 2>/dev/null | awk '{s+=$1; n++} END {printf "%d carpeta(s), %.1f GB en total", n, s/1048576}')"
  liviano 600 find /home -xdev -type d -name node_modules -prune -print0 2>/dev/null | xargs -0 -r du -sk 2>/dev/null | sort -rn | head -8 \
    | awk '{printf "   %8.0f MB  %s\n", $1/1024, $2}'

  # ----------------------------------------------------------------------------------------------- REINICIOS
  sec "REINICIOS · PM2 de cada cuenta"
  local owner bin node_dir json salida
  for h in /root /home/*; do
    u="$(basename "$h")"; [ "$h" = /root ] && u=root
    [ -x "$h" ] || continue
    [ -d "$h/.pm2" ] || continue
    owner="$(stat -c %U "$h/.pm2" 2>/dev/null)"
    sub "cuenta: $u  (dueño de .pm2: $owner)"
    if [ ! -f "$h/.pm2/pm2.pid" ] || ! vivo_pid "$(cat "$h/.pm2/pm2.pid" 2>/dev/null)"; then
      nota "el demonio de PM2 NO está vivo (o no se ve): no se le pregunta, para no arrancarlo. Procesos node de ese dueño: $(pgrep -u "$owner" -c node 2>/dev/null | head -1)"
      continue
    fi
    # Se recorren TODAS las versiones de node de la cuenta (la más nueva primero) y se queda con la primera que tenga
    # pm2: en bin/pm2, o —como en c001-2027, que lo tiene sin el enlace— en lib/node_modules/pm2/bin/pm2.
    # Mirar solo la última versión fallaba cuando pm2 estaba instalado en otra (orden 156).
    bin=""; node_dir=""
    for d in $(ls -d "$h"/.nvm/versions/node/*/bin 2>/dev/null | sort -rV); do
      if [ -x "$d/pm2" ]; then bin="$d/pm2"; node_dir="$d"; break; fi
      if [ -f "$d/../lib/node_modules/pm2/bin/pm2" ]; then bin="$d/../lib/node_modules/pm2/bin/pm2"; node_dir="$d"; break; fi
    done
    if [ -z "$bin" ]; then bin="$(command -v pm2 2>/dev/null)"; node_dir="$(dirname "${bin:-/nonexistent}")"; fi
    if [ -z "$bin" ] || [ ! -e "$bin" ]; then nota "no encontré el ejecutable pm2 de esa cuenta (ni global)"; continue; fi
    if [ "$(id -un)" = "$owner" ]; then
      json="$(PM2_HOME="$h/.pm2" PATH="$node_dir:$PATH" timeout 60 "$bin" jlist 2>/dev/null)"
    else
      json="$(timeout 60 runuser -u "$owner" -- env "PATH=$node_dir:/usr/bin:/bin" "PM2_HOME=$h/.pm2" "$bin" jlist 2>/dev/null)"
    fi
    if [ -z "$json" ]; then
      if [ "$SOY_ROOT" -eq 0 ] && [ "$(id -un)" != "$owner" ]; then nota "sin permiso para preguntarle a ese demonio (hay que ser root o el dueño)"; else nota "pm2 jlist no devolvió nada"; fi
      continue
    fi
    salida="$(python3 -I -c "$PY_TABLA" "$u" <<<"$json" 2>&1)"
    printf '%s\n' "$salida" | grep -av '^@@'
    RESUMEN_PM2+="$(printf '%s\n' "$salida" | sed -n 's/^@@RES|//p')"$'\n'
    REGISTRO_LOGS+="$(printf '%s\n' "$salida" | sed -n 's/^@@LOG|//p')"$'\n'
  done

  sub "Comparación: restart_time de todos los procesos (cuenta | proceso | restarts | inestables | estado | creado)"
  printf '%s' "$RESUMEN_PM2" | grep -a . | sort -t'|' -k3 -nr | awk -F'|' '{printf "   %-30s %-26s %8s %9s  %-8s %s\n", $1, $2, $3, $4, $5, $6}'

  sub "Logs de error y de salida de c001-2027 (últimas 80 y 40 líneas) y de cualquier proceso con >= 100 reinicios (últimas 20)"
  local linea cuenta nombre lerr lout lruta rt
  printf '%s' "$REGISTRO_LOGS" | grep -a . | while IFS='|' read -r cuenta nombre lerr lout lruta; do
    rt="$(printf '%s' "$RESUMEN_PM2" | awk -F'|' -v c="$cuenta" -v n="$nombre" '$1==c && $2==n {print $3; exit}')"
    local es_c001=0 n_err=0 n_out=0
    case "$cuenta $lruta" in *c001*|*C001*) es_c001=1; n_err=80; n_out=40 ;; esac
    if [ "$es_c001" -eq 0 ] && [ "${rt:-0}" -ge 100 ]; then n_err=20; fi
    [ "$n_err" -eq 0 ] && continue
    echo
    nota "[$cuenta / $nombre]  restarts: ${rt:-?}"
    for f in "$lerr:$n_err:error" "$lout:$n_out:salida"; do
      local ruta="${f%%:*}" resto="${f#*:}"; local n="${resto%%:*}" tipo="${resto#*:}"
      [ "$n" -eq 0 ] && continue
      if [ -r "$ruta" ]; then
        nota "log de $tipo: $ruta  ($(du -h "$ruta" 2>/dev/null | cut -f1); última escritura $(stat -c %y "$ruta" 2>/dev/null | cut -c1-19))"
        tail -n "$n" "$ruta" 2>/dev/null | sano | sed 's/^/      | /'
      else nota "log de $tipo: $ruta (sin acceso o no existe)"; fi
    done
    if [ "$es_c001" -eq 1 ]; then
      nota "PM2 tiene anotado el proceso creado el: $(printf '%s' "$RESUMEN_PM2" | awk -F'|' -v c="$cuenta" -v n="$nombre" '$1==c && $2==n {print $6; exit}') (si los reinicios son de años, meses o días)"
    fi
  done

  # Si PM2 de c001 no contestó (jlist falló), los logs se leen directamente del disco: no dependen del demonio.
  if ! printf '%s' "$REGISTRO_LOGS" | grep -aq c001; then
    for h in /home/*c001*; do
      [ -d "$h/.pm2/logs" ] && [ -x "$h" ] || continue
      echo
      nota "[$(basename "$h")]  PM2 no contestó: logs leídos directamente de $h/.pm2/logs"
      for f in "$h"/.pm2/logs/*error*.log; do
        [ -r "$f" ] || continue
        nota "log de error: $f  ($(du -h "$f" 2>/dev/null | cut -f1); última escritura $(stat -c %y "$f" 2>/dev/null | cut -c1-19)); últimas 80 líneas:"
        tail -n 80 "$f" 2>/dev/null | sano | sed 's/^/      | /'
      done
      for f in "$h"/.pm2/logs/*out*.log; do
        [ -r "$f" ] || continue
        nota "log de salida: $f  ($(du -h "$f" 2>/dev/null | cut -f1); última escritura $(stat -c %y "$f" 2>/dev/null | cut -c1-19)); últimas 40 líneas:"
        tail -n 40 "$f" 2>/dev/null | sano | sed 's/^/      | /'
      done
    done
  fi

  sec "REINICIOS · ¿algo que reinicie a propósito?"
  sub "crontab de root y de cada cuenta (las líneas que parezcan credencial se ocultan)"
  local usr
  for usr in root $(ls /home 2>/dev/null); do
    id "$usr" >/dev/null 2>&1 || continue
    if [ "$SOY_ROOT" -eq 1 ] || [ "$usr" = "$(id -un)" ]; then
      local ct; ct="$(crontab -l -u "$usr" 2>/dev/null | grep -av '^\s*#' | grep -av '^\s*$')"
      [ -n "$ct" ] && { nota "$usr:"; printf '%s\n' "$ct" | sano | sed 's/^/        /'; }
    fi
  done
  sub "/etc/crontab, /etc/cron.d y los guiones de cron que mencionan pm2, reiniciar o restart"
  grep -rnEi 'pm2|reiniciar|restart' /etc/crontab /etc/cron.d /etc/cron.hourly /etc/cron.daily /etc/cron.weekly /var/spool/cron 2>/dev/null | sano | head -30
  sub "timers de systemd y unidades relacionadas con pm2 / reinicio"
  systemctl list-timers --all --no-pager 2>/dev/null | head -25
  systemctl list-units --all --no-pager 2>/dev/null | grep -aiE 'pm2|reinici' | head -10
  sub "Unidades systemd de PM2: ¿el servicio mismo se reinicia? (NRestarts, desde cuándo está activo, eventos de 7 días)"
  local un
  for un in $(systemctl list-units --all --no-pager --plain --no-legend 'pm2-*.service' 2>/dev/null | awk '{print $1}'); do
    printf '   %-44s %s\n' "$un" "$(systemctl show "$un" -p ActiveState -p SubState -p NRestarts -p ActiveEnterTimestamp --no-pager 2>/dev/null | tr '\n' ' ')"
    nota "   eventos Started/Stopped/Failed en 7 días: $(journalctl -u "$un" --since '7 days ago' --no-pager 2>/dev/null | grep -aciE 'Started|Stopped|Failed|Deactivated')"
  done
  sub "pm2.log del demonio de las cuentas con muchos reinicios y de c001-2027: salidas por día y las últimas 12 (con código y señal)"
  { printf '%s' "$RESUMEN_PM2" | awk -F'|' '$3+0 >= 100 || $1 ~ /c001/ {print $1}'; ls /home 2>/dev/null | grep -a c001; } | sort -u | while read -r cta; do
    local pl="/home/$cta/.pm2/pm2.log"; [ "$cta" = root ] && pl=/root/.pm2/pm2.log
    [ -r "$pl" ] || { nota "$cta: pm2.log no legible ($pl)"; continue; }
    nota "$cta: $pl ($(du -h "$pl" | cut -f1)); salidas por día (últimos 10 días con salidas):"
    grep -aE 'exited with code|exceeded|memory|SIGKILL|SIGTERM|stopped|Process .* in a stopped|restart' "$pl" | sed -En 's/^([0-9]{4}-[0-9]{2}-[0-9]{2})T.*/\1/p' | sort | uniq -c | tail -10 | awk '{printf "        %s × %s\n", $2, $1}'
    nota "últimas 12 líneas con salida/reinicio:"
    grep -aE 'exited with code|exceeded|SIGKILL|SIGTERM|restart' "$pl" | tail -12 | sano | sed 's/^/        | /'
  done
  sub "scripts/reiniciar-instancia.sh: ¿en uso ahora, o referido por alguna tarea?"
  pgrep -af 'reiniciar-instancia' 2>/dev/null | grep -v 'pgrep' | head -5; nota "(fin de la lista de procesos)"
  grep -rIl 'reiniciar-instancia' /etc/cron* /var/spool/cron /etc/systemd/system 2>/dev/null | head -5

  sub "El actualizador de parches: cuántos reinicios provocó y cuándo (logs/actualizaciones.log de cada instalación)"
  local lg inst
  VISTO=()
  for lg in /home/*/htdocs/*/logs/actualizaciones.log; do
    [ -r "$lg" ] || continue
    ya_visto "$lg" && continue
    inst="$(basename "$(dirname "$(dirname "$lg")")")"
    printf '   %-52s %7s   órdenes: %-5s reinicios de PM2: %-5s parches aplicados: %s\n' "$inst" "$(du -h "$lg" | cut -f1)" \
      "$(grep -ac '^=== Actualizaci' "$lg")" "$(grep -ac 'restartProcessId' "$lg")" "$(grep -aEc 'Parche #?[0-9]+ aplicado correctamente' "$lg")"
    nota "   órdenes por día (últimos 8 días con actividad): $(grep -a '^=== Actualizaci' "$lg" | sed -En 's/.*— ([0-9]{4}-[0-9]{2}-[0-9]{2})T.*/\1/p' | sort | uniq -c | tail -8 | awk '{printf "%s×%s  ", $2, $1}')"
  done
  [ -z "$(ls /home/*/htdocs/*/logs/actualizaciones.log 2>/dev/null)" ] && nota "(no se alcanza ningún logs/actualizaciones.log desde esta cuenta)"

  sub "Memoria agotada o procesos matados por el kernel (últimos 7 días)"
  nota "dmesg:"; dmesg -T 2>/dev/null | grep -aiE 'out of memory|killed process|oom-kill|oom_reaper' | tail -15
  nota "journalctl -k:"; journalctl -k --since '7 days ago' --no-pager 2>/dev/null | grep -aiE 'out of memory|killed process|oom-kill' | tail -15
  if [ "$SOY_ROOT" -eq 1 ]; then nota "(fin; si no hay líneas arriba, no hubo)"
  else nota "(fin. OJO: sin ser root, dmesg y el journal del sistema suelen estar restringidos: aquí «sin líneas» NO significa «no hubo»)"; fi

  # ----------------------------------------------------------------------------------------------- ALERTAS
  sec "ALERTAS AUTOMÁTICAS (reglas simples sobre lo medido arriba)"
  df -P / | awk 'NR==2 {gsub("%","",$5); if ($5+0 >= 90) printf "   URGENTE: el disco raíz está al %s%% (libre %.1f GB)\n", $5, $4/1048576; else printf "   Disco raíz al %s%% (libre %.1f GB)\n", $5, $4/1048576}'
  printf '%s' "$RESUMEN_PM2" | awk -F'|' '$3+0 >= 100 {printf "   REINICIOS ALTOS: %s / %s: %s reinicios (%s inestables), creado %s\n", $1, $2, $3, $4, $6}'
  local jg; jg="$(journalctl --disk-usage 2>/dev/null | grep -oE '[0-9.]+[KMGT]' | tail -1)"
  [ -n "$jg" ] && nota "journal de systemd: $jg"
  echo
  echo "FIN del diagnóstico. Nada se borró, movió ni reinició. Informe: $INFORME"
}

principal 2>&1 | tee -a "$INFORME"
[ "$SOY_ROOT" -eq 1 ] && chown --reference=/home/gariasappelectoral "$INFORME" 2>/dev/null
exit 0
