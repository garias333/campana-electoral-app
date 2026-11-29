<#
.SYNOPSIS
  ORDEN 161 — Trae al PC de la oficina (Windows) la copia de respaldo que el servidor deja lista cada noche.

.DESCRIPTION
  El servidor (scripts/preparar-respaldo-externo.sh) deja en /srv/respaldos-externos:
      ESTADO.txt              lo último que pasó, SIEMPRE (fecha, resultado, última copia buena)
      ultimo/<base>.sql.gz    un volcado por base
      ultimo/MANIFIESTO.txt   fecha y OK/FALLA POR BASE, con tamaño y sha256 de cada archivo
      ultimo/SHA256SUMS       las sumas, para comprobar que lo bajado llegó entero

  Este script, que corre en Windows con la tarea programada de abajo:
    1. Baja ESTADO.txt, MANIFIESTO.txt y SHA256SUMS (poco) y mira si el servidor SÍ generó una copia
       reciente y si alguna base salió en FALLA. Un respaldo que falla no avisa por sí solo: aquí se avisa.
    2. Si esa copia todavía no está en el PC, baja los .sql.gz que nombra SHA256SUMS (solo esos, y solo con
       nombres de archivo normales) a una carpeta temporal.
    3. Comprueba CADA archivo contra SHA256SUMS y contra el sha256 del manifiesto. Si uno no coincide, no se
       guarda nada: la copia buena anterior queda como estaba.
    4. Guarda la copia en  <Destino>\copias\AAAA-MM-DD_HHMMZ  (hora UTC de la copia del servidor) y deja las
       últimas N; borra las más viejas solo DESPUÉS de verificar la nueva.
    5. Escribe <Destino>\ESTADO-LOCAL.txt y <Destino>\respaldo.log; si algo anda mal deja <Destino>\ALERTA.txt
       (se borra sola cuando todo vuelve a estar bien) y, con -Avisar, una ventana.

  CÓDIGOS DE SALIDA (la tarea programada los muestra en «Resultado de la última ejecución»):
      0  todo bien: copia verificada y el servidor sin fallas
      1  no se pudo bajar o verificar (red, llave, archivo que no coincide, disco lleno)
      2  se bajó y verificó, pero el servidor reporta FALLA en alguna base o en su última corrida
      3  el servidor NO generó una copia reciente (el cron del servidor no corrió, o se atascó)

.NOTES
  SOLO LEE: el usuario `respaldoweb` del servidor entra a una jaula sftp de SOLO LECTURA. Este script no puede
  borrar ni cambiar nada allá.

  REQUISITOS: Windows 10/11 con «Cliente OpenSSH» (Configuración > Aplicaciones > Funciones opcionales) y
  PowerShell 5.1 o superior. Lo que usa: sftp.exe.

  ===== INSTALACIÓN EN EL PC (una sola vez) =====

  1. La llave. En PowerShell DE WINDOWS (no en la consola del servidor), SIN clave (la tarea corre sola; la protege
     el permiso del archivo). Cuando pregunte la clave («Enter passphrase»), solo pulse Enter, y Enter otra vez:
       New-Item -ItemType Directory -Force "$env:USERPROFILE\.ssh" | Out-Null
       ssh-keygen -t ed25519 -f "$env:USERPROFILE\.ssh\respaldo_estrategia" -C oficina-windows
     (No se usa -N '""': en PowerShell 7 esas comillas llegarían como la clave misma.)
     Windows se niega a usar una llave que otros usuarios puedan leer; se deja solo para usted:
       icacls "$env:USERPROFILE\.ssh\respaldo_estrategia" /inheritance:r /grant:r "$($env:USERNAME):(R)"
     Se entrega SOLO la pública (el archivo .pub, una línea) a quien administra el servidor:
       Get-Content "$env:USERPROFILE\.ssh\respaldo_estrategia.pub"
     La privada (sin .pub) NO sale de este PC ni se manda por correo.

  2. Este archivo, en una carpeta fija, por ejemplo  C:\Respaldos\traer-respaldo.ps1

  3. Comprobar la conexión (no baja las copias grandes; solo lee ESTADO y el manifiesto). La primera vez
     acepta la huella del servidor y la recuerda; si algún día CAMBIA, se niega (eso es lo correcto):
       powershell -NoProfile -ExecutionPolicy Bypass -File C:\Respaldos\traer-respaldo.ps1 `
         -Servidor el.servidor.com -Llave "$env:USERPROFILE\.ssh\respaldo_estrategia" -Destino D:\Respaldos\estrategia -Comprobar

  4. La tarea programada (corre cuando el PC está encendido y con su sesión abierta; si el PC estaba apagado a
     esa hora, corre apenas pueda). El servidor deja la copia lista a las 00:00 de Colombia y tarda unos minutos:
     cualquier hora a partir de las 01:00 sirve; aquí, 07:30 (cuando abre la oficina):
       $accion = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument ('-NoProfile -ExecutionPolicy Bypass -File "C:\Respaldos\traer-respaldo.ps1" -Servidor el.servidor.com -Llave "' + $env:USERPROFILE + '\.ssh\respaldo_estrategia" -Destino "D:\Respaldos\estrategia" -Avisar')
       $cuando = New-ScheduledTaskTrigger -Daily -At 7:30am
       $ajustes = New-ScheduledTaskSettingsSet -StartWhenAvailable -RunOnlyIfNetworkAvailable -ExecutionTimeLimit (New-TimeSpan -Hours 3)
       Register-ScheduledTask -TaskName 'Respaldo Estrategia' -Action $accion -Trigger $cuando -Settings $ajustes

  5. Cada tanto, mirar <Destino>\ESTADO-LOCAL.txt (¿la fecha es de ayer o de hoy?) y que NO exista ALERTA.txt.
     Y de vez en cuando, RESTAURAR una copia en una base de prueba: un respaldo que nunca se restauró no es un respaldo.

  PESO: la copia pesa unos 580 MB (territoriosdb, comprimida, es el 80 %). Con -Copias 14 son unos 8 GB.

  NO PROBADO EN WINDOWS: este archivo se escribió en un servidor Linux, sin PowerShell. La lógica del lado servidor
  sí tiene prueba; este lado, no. Por eso existe -Comprobar: corra eso primero y mande lo que salga si algo falla.
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)] [ValidatePattern('^[A-Za-z0-9._-]+$')] [string] $Servidor,
    [Parameter(Mandatory = $true)] [string] $Llave,
    [string] $Destino = (Join-Path $env:USERPROFILE 'Respaldos-Estrategia'),
    [ValidatePattern('^[A-Za-z0-9._-]+$')] [string] $Usuario = 'respaldoweb',
    [ValidateRange(1, 65535)] [int] $Puerto = 22,
    [ValidateRange(3, 3650)] [int] $Copias = 14,
    [ValidateRange(2, 720)] [int] $MaxHorasViejo = 30,
    [switch] $Comprobar,
    [switch] $Avisar
)

Set-StrictMode -Version 2
$ErrorActionPreference = 'Stop'

$script:Codigo = 0
$script:Avisos = New-Object System.Collections.Generic.List[string]
$script:Temp = $null
$script:Sftp = $null
$script:Registro = $null

function Escribir-Registro {
    param([string] $Texto)
    $linea = '[{0}] {1}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $Texto
    Write-Host $linea
    if ($script:Registro) {
        try { Add-Content -LiteralPath $script:Registro -Value $linea -Encoding UTF8 } catch { }
    }
}

function Subir-Codigo {
    # Se queda con el más grave: 1 (no se pudo) > 3 (servidor sin copia reciente) > 2 (el servidor reporta fallas) > 0.
    param([int] $Nuevo, [string] $Mensaje)
    $orden = @{ 0 = 0; 2 = 1; 3 = 2; 1 = 3 }
    if ($orden[$Nuevo] -gt $orden[$script:Codigo]) { $script:Codigo = $Nuevo }
    $script:Avisos.Add($Mensaje)
    Escribir-Registro ('AVISO: ' + $Mensaje)
}

function Leer-Claves {
    # Archivos CLAVE=valor del servidor (ESTADO.txt y la cabecera de MANIFIESTO.txt).
    param([string] $Ruta)
    $h = @{}
    foreach ($linea in (Get-Content -LiteralPath $Ruta -Encoding UTF8)) {
        if ($linea -match '^([A-Z_0-9]+)=(.*)$') { $h[$Matches[1]] = $Matches[2].Trim() }
    }
    return $h
}

function Ejecutar-Sftp {
    # Corre sftp.exe con un archivo de comandos. Devuelve @{ Codigo; Salida; Error }.
    # Todo es SOLO LECTURA: lcd y get. Rutas del servidor siempre absolutas (la jaula las ve desde /).
    param([string[]] $Comandos, [string] $CarpetaLocal)
    $lote = Join-Path $script:Temp ('lote-' + [guid]::NewGuid().ToString('N') + '.txt')
    $lineas = @('lcd "' + ($CarpetaLocal -replace '\\', '/') + '"') + $Comandos
    [System.IO.File]::WriteAllLines($lote, $lineas, (New-Object System.Text.UTF8Encoding($false)))
    $salida = $lote + '.out'
    $errores = $lote + '.err'
    $argumentos = '-b "' + $lote + '" -P ' + $Puerto + ' -i "' + $Llave + '"' +
        ' -o BatchMode=yes -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new' +
        ' -o ConnectTimeout=30 -o ServerAliveInterval=30 -o ServerAliveCountMax=6 ' + $Usuario + '@' + $Servidor
    $p = Start-Process -FilePath $script:Sftp -ArgumentList $argumentos -Wait -PassThru -NoNewWindow `
        -RedirectStandardOutput $salida -RedirectStandardError $errores
    $texto = ''
    $textoError = ''
    if (Test-Path -LiteralPath $salida) { $texto = (Get-Content -LiteralPath $salida -Raw -ErrorAction SilentlyContinue) }
    if (Test-Path -LiteralPath $errores) { $textoError = (Get-Content -LiteralPath $errores -Raw -ErrorAction SilentlyContinue) }
    if ($null -eq $texto) { $texto = '' }
    if ($null -eq $textoError) { $textoError = '' }
    return @{ Codigo = $p.ExitCode; Salida = $texto; Error = $textoError }
}

function Avisar-Problema {
    param([string] $Texto)
    try {
        Add-Type -AssemblyName System.Windows.Forms
        [void][System.Windows.Forms.MessageBox]::Show($Texto, 'Respaldo Estrategia', 'OK', 'Warning')
    } catch { }
}

function Principal {
    # --- comprobaciones previas ---
    $cmd = Get-Command 'sftp.exe' -ErrorAction SilentlyContinue
    if (-not $cmd) { throw 'No encuentro sftp.exe. Instale el "Cliente OpenSSH" (Configuracion > Aplicaciones > Funciones opcionales).' }
    $script:Sftp = $cmd.Source
    if ($Llave.Contains('"') -or $Destino.Contains('"')) { throw 'Las rutas no pueden llevar comillas dobles.' }
    if (-not (Test-Path -LiteralPath $Llave -PathType Leaf)) { throw ('No existe la llave: ' + $Llave) }

    $copiasDir = Join-Path $Destino 'copias'
    New-Item -ItemType Directory -Force -Path $copiasDir | Out-Null
    $script:Registro = Join-Path $Destino 'respaldo.log'
    $script:Temp = Join-Path $Destino ('.tmp-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '-' + $PID)
    New-Item -ItemType Directory -Force -Path $script:Temp | Out-Null
    Escribir-Registro ('Inicio. Servidor ' + $Servidor + ':' + $Puerto + ', usuario ' + $Usuario + ($(if ($Comprobar) { ' (solo comprobar)' } else { '' })))

    # --- 1. lo poco: ESTADO, manifiesto y sumas ---
    $r = Ejecutar-Sftp -Comandos @('get /ESTADO.txt', 'get /ultimo/MANIFIESTO.txt', 'get /ultimo/SHA256SUMS') -CarpetaLocal $script:Temp
    if ($r.Codigo -ne 0) {
        throw ('No pude leer ESTADO.txt y el manifiesto del servidor (sftp salio con ' + $r.Codigo + '). ' + (($r.Error + ' ' + $r.Salida).Trim()))
    }
    $estado = Leer-Claves (Join-Path $script:Temp 'ESTADO.txt')
    $manifiesto = Join-Path $script:Temp 'MANIFIESTO.txt'
    $cabecera = Leer-Claves $manifiesto
    foreach ($k in @('FECHA_UTC', 'RESULTADO')) { if (-not $estado.ContainsKey($k)) { throw ('ESTADO.txt no trae ' + $k + ': no es lo que se esperaba.') } }
    if (-not $cabecera.ContainsKey('FECHA_UTC')) { throw 'MANIFIESTO.txt no trae FECHA_UTC: no es lo que se esperaba.' }

    # ¿El servidor generó una copia reciente?
    $culture = [System.Globalization.CultureInfo]::InvariantCulture
    $ultimaCorrida = [DateTimeOffset]::Parse($estado['FECHA_UTC'], $culture)
    $horas = ([DateTimeOffset]::UtcNow - $ultimaCorrida).TotalHours
    Escribir-Registro ('Servidor: ultima corrida ' + $estado['FECHA_UTC'] + ' (hace ' + [math]::Round($horas, 1) + ' h), resultado ' + $estado['RESULTADO'] + ', ultima copia ' + $(if ($estado.ContainsKey('ULTIMA_COPIA_UTC')) { $estado['ULTIMA_COPIA_UTC'] } else { '?' }))
    if ($horas -gt $MaxHorasViejo) {
        Subir-Codigo 3 ('El servidor NO genero una copia en las ultimas ' + $MaxHorasViejo + ' h (la ultima corrida fue ' + $estado['FECHA_UTC'] + '). Revise el cron del servidor.')
    }
    if ($estado['RESULTADO'] -ne 'OK') {
        $nota = ''
        if ($estado.ContainsKey('NOTA')) { $nota = ' Nota: ' + $estado['NOTA'] }
        Subir-Codigo 2 ('La ultima corrida del servidor termino en ' + $estado['RESULTADO'] + ' (bases OK: ' + $estado['BASES_OK'] + ', FALLA: ' + $estado['BASES_FALLA'] + ').' + $nota)
    }

    # Lo que dice el manifiesto, base por base.
    $bases = @()
    $totalBytes = [int64]0
    foreach ($linea in (Get-Content -LiteralPath $manifiesto -Encoding UTF8)) {
        if ($linea -match '^(OK|FALLA)\s+(\S+)\s') {
            $estadoBase = $Matches[1]
            $nombreBase = $Matches[2]
            $archivo = $null; $sha = $null; $bytes = [int64]0; $conserva = $false
            if ($linea -match 'archivo=(\S+)') { $archivo = $Matches[1] }
            if ($linea -match 'sha256=([0-9a-fA-F]{64})') { $sha = $Matches[1].ToLower() }
            if ($linea -match 'bytes=(\d+)') { $bytes = [int64]$Matches[1] }
            if ($linea -match 'conserva=SI') { $conserva = $true }
            if ($estadoBase -eq 'FALLA') {
                $detalle = ''
                if ($linea -match 'detalle="([^"]*)"') { $detalle = $Matches[1] }
                $extra = $(if ($conserva) { ' (el servidor conserva la copia anterior de esa base)' } else { ' (NO hay copia de esa base)' })
                Subir-Codigo 2 ('Base ' + $nombreBase + ' en FALLA en el servidor: ' + $detalle + $extra)
            }
            if ($archivo) {
                $bases += @{ Base = $nombreBase; Archivo = $archivo; Sha = $sha; Bytes = $bytes }
                $totalBytes += $bytes
            }
        }
    }
    Escribir-Registro ('Manifiesto: ' + $cabecera['FECHA_UTC'] + ', ' + $bases.Count + ' archivo(s), ' + [math]::Round($totalBytes / 1MB, 1) + ' MB')

    # Las sumas: solo nombres de archivo normales (nunca se arma un comando de sftp con algo raro).
    $sumas = @{}
    foreach ($linea in (Get-Content -LiteralPath (Join-Path $script:Temp 'SHA256SUMS') -Encoding UTF8)) {
        if ($linea -match '^([0-9a-fA-F]{64})\s+\*?(\S+)$') {
            # Se guardan los grupos ANTES de la siguiente comparacion: -notmatch TAMBIEN pisa $Matches (fue el primer fallo real en Windows).
            $sumaHash = $Matches[1].ToLower()
            $sumaNombre = $Matches[2]
            if ($sumaNombre -notmatch '^[A-Za-z0-9_.-]+\.sql\.gz$') { throw ('SHA256SUMS trae un nombre que no es de un volcado: ' + $sumaNombre) }
            $sumas[$sumaNombre] = $sumaHash
        }
    }
    if ($sumas.Count -eq 0) { throw 'SHA256SUMS esta vacio: no hay nada que bajar.' }
    foreach ($b in $bases) {
        if (-not $sumas.ContainsKey($b.Archivo)) { throw ('El manifiesto nombra ' + $b.Archivo + ' y SHA256SUMS no lo trae.') }
        if ($b.Sha -and ($b.Sha -ne $sumas[$b.Archivo])) { throw ('El sha256 de ' + $b.Archivo + ' no es el mismo en el manifiesto y en SHA256SUMS (el servidor esta mal).') }
    }

    $nombreCopia = ([DateTimeOffset]::Parse($cabecera['FECHA_UTC'], $culture)).UtcDateTime.ToString('yyyy-MM-dd_HHmm') + 'Z'
    $final = Join-Path $copiasDir $nombreCopia

    if ($Comprobar) {
        Escribir-Registro ('Comprobacion terminada: la conexion y la llave sirven. La copia del servidor seria ' + $nombreCopia + '.')
        return
    }
    if (Test-Path -LiteralPath $final) {
        Escribir-Registro ('La copia ' + $nombreCopia + ' ya esta en este PC: no se baja otra vez.')
        return
    }

    # --- 2. disco ---
    $necesario = [int64]($totalBytes * 1.1) + 200MB
    $raiz = $null
    $libre = $null
    try {
        $raiz = [System.IO.Path]::GetPathRoot((Resolve-Path -LiteralPath $Destino).Path)
        $libre = ([System.IO.DriveInfo]::new($raiz)).AvailableFreeSpace
    } catch {
        Escribir-Registro 'No pude medir el espacio libre (una carpeta de red?): sigo sin esa comprobacion.'
    }
    if (($null -ne $libre) -and ($libre -lt $necesario)) {
        throw ('Disco insuficiente en ' + $raiz + ': libres ' + [math]::Round($libre / 1MB) + ' MB, hacen falta ' + [math]::Round($necesario / 1MB) + ' MB.')
    }

    # --- 3. bajar ---
    $datos = Join-Path $script:Temp 'datos'
    New-Item -ItemType Directory -Force -Path $datos | Out-Null
    $comandos = @()
    foreach ($nombre in ($sumas.Keys | Sort-Object)) { $comandos += ('get /ultimo/' + $nombre) }
    Escribir-Registro ('Bajando ' + $comandos.Count + ' archivo(s) a una carpeta temporal...')
    $r = Ejecutar-Sftp -Comandos $comandos -CarpetaLocal $datos
    if ($r.Codigo -ne 0) { throw ('La descarga se corto (sftp salio con ' + $r.Codigo + '). ' + (($r.Error + ' ' + $r.Salida).Trim())) }

    # --- 4. verificar CADA archivo ---
    $malos = @()
    foreach ($nombre in ($sumas.Keys | Sort-Object)) {
        $ruta = Join-Path $datos $nombre
        if (-not (Test-Path -LiteralPath $ruta -PathType Leaf)) { $malos += ($nombre + ' (no llego)'); continue }
        $hash = (Get-FileHash -LiteralPath $ruta -Algorithm SHA256).Hash.ToLower()
        if ($hash -ne $sumas[$nombre]) { $malos += ($nombre + ' (la suma no coincide)') }
    }
    if ($malos.Count -gt 0) { throw ('No se guarda nada: fallo la verificacion de ' + ($malos -join '; ') + '. La copia buena anterior queda como estaba.') }
    Escribir-Registro ('Verificados ' + $sumas.Count + ' archivo(s) contra SHA256SUMS: todos coinciden.')

    # --- 5. guardar ---
    foreach ($f in @('ESTADO.txt', 'MANIFIESTO.txt', 'SHA256SUMS')) { Copy-Item -LiteralPath (Join-Path $script:Temp $f) -Destination (Join-Path $datos $f) }
    Move-Item -LiteralPath $datos -Destination $final
    Escribir-Registro ('Guardada la copia ' + $nombreCopia + ' en ' + $final)

    # --- 6. rotar: solo despues de guardar y verificar la nueva ---
    $viejas = Get-ChildItem -LiteralPath $copiasDir -Directory | Where-Object { $_.Name -match '^\d{4}-\d{2}-\d{2}_\d{4}Z$' } | Sort-Object Name -Descending | Select-Object -Skip $Copias
    foreach ($v in $viejas) {
        Escribir-Registro ('Rotacion: quito la copia vieja ' + $v.Name)
        Remove-Item -LiteralPath $v.FullName -Recurse -Force
    }
}

# ============================== cuerpo ==============================
$bloqueo = $null
$cerrojo = $null
try {
    New-Item -ItemType Directory -Force -Path $Destino | Out-Null
    $bloqueo = Join-Path $Destino '.bloqueo'
    try {
        $cerrojo = [System.IO.File]::Open($bloqueo, [System.IO.FileMode]::OpenOrCreate, [System.IO.FileAccess]::ReadWrite, [System.IO.FileShare]::None)
    } catch [System.IO.IOException] {
        Write-Host 'Ya hay otra ejecucion de este respaldo en curso: no hago nada.'
        exit 0
    }
    Principal
} catch {
    $script:Codigo = 1
    $mensaje = $_.Exception.Message + ' (linea ' + $_.InvocationInfo.ScriptLineNumber + ' del script)'
    $script:Avisos.Add($mensaje)
    if ($script:Registro) { Escribir-Registro ('FALLA: ' + $mensaje) } else { Write-Host ('FALLA: ' + $mensaje) }
} finally {
    if ($script:Temp -and (Test-Path -LiteralPath $script:Temp)) { Remove-Item -LiteralPath $script:Temp -Recurse -Force -ErrorAction SilentlyContinue }
    if ($cerrojo) { $cerrojo.Close() }
}

# --- resultado local: ESTADO-LOCAL.txt y ALERTA.txt ---
try {
    $ultimas = ''
    $copiasDir = Join-Path $Destino 'copias'
    if (Test-Path -LiteralPath $copiasDir) {
        $ultimaCopia = Get-ChildItem -LiteralPath $copiasDir -Directory | Where-Object { $_.Name -match '^\d{4}-\d{2}-\d{2}_\d{4}Z$' } | Sort-Object Name -Descending | Select-Object -First 1
        if ($ultimaCopia) { $ultimas = $ultimaCopia.Name }
    }
    $resumen = @(
        ('FECHA_LOCAL=' + (Get-Date -Format 'yyyy-MM-dd HH:mm:ss')),
        ('CODIGO=' + $script:Codigo),
        ('ULTIMA_COPIA_BUENA=' + $(if ($ultimas) { $ultimas } else { 'ninguna' })),
        ('MODO=' + $(if ($Comprobar) { 'comprobar' } else { 'normal' }))
    )
    foreach ($a in $script:Avisos) { $resumen += ('AVISO=' + $a) }
    if (-not $Comprobar) { Set-Content -LiteralPath (Join-Path $Destino 'ESTADO-LOCAL.txt') -Value $resumen -Encoding UTF8 }
    $alerta = Join-Path $Destino 'ALERTA.txt'
    if ($script:Codigo -ne 0) {
        Set-Content -LiteralPath $alerta -Value (@('RESPALDO CON PROBLEMAS (codigo ' + $script:Codigo + ') - ' + (Get-Date -Format 'yyyy-MM-dd HH:mm:ss')) + $script:Avisos) -Encoding UTF8
        if ($Avisar) { Avisar-Problema (('El respaldo tiene problemas (codigo ' + $script:Codigo + '):' + [Environment]::NewLine) + ($script:Avisos -join [Environment]::NewLine)) }
    } elseif ((Test-Path -LiteralPath $alerta) -and (-not $Comprobar)) {
        Remove-Item -LiteralPath $alerta -Force
    }
    # el registro no crece sin fin: las ultimas 2000 lineas
    if ($script:Registro -and (Test-Path -LiteralPath $script:Registro)) {
        $todas = Get-Content -LiteralPath $script:Registro -Encoding UTF8
        if ($todas.Count -gt 2000) { Set-Content -LiteralPath $script:Registro -Value ($todas | Select-Object -Last 2000) -Encoding UTF8 }
    }
} catch {
    Write-Host ('No pude escribir el estado local: ' + $_.Exception.Message)
}
Write-Host ('Codigo de salida: ' + $script:Codigo)
exit $script:Codigo
