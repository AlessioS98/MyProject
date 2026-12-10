<#
  Gestione Contratti di Affitto - avvio automatico sui PC ESTERNI

  Non serve lanciarlo a mano: lo esegue l'attivita' pianificata creata da
  "Avvio automatico altri PC.cmd" a ogni accesso a Windows.

  Cosa fa:
    1. controlla se il programma (sul PC principale) risponde;
    2. se risponde apre subito la pagina nel browser e termina;
    3. se non risponde prova a svegliare il PC principale (Wake-on-LAN)
       e riprova ogni "Intervallo" secondi, per un massimo di "Minuti"
       minuti; appena il programma risponde apre la pagina e termina.

  Uso (lo fa l'installatore, di solito non serve a mano):
      powershell -File avvio-client.ps1 -Url "http://PC:3000/,http://1.2.3.4:3000/" -Mac "AA-BB-CC-DD-EE-FF" -Minuti 10
      powershell -File avvio-client.ps1 -Url "..." -Prova     (solo prova: non apre il browser)
#>
param(
  [string]$Url = '',
  [string]$Mac = '',
  [int]$Minuti = 10,
  [int]$Intervallo = 10,
  [string]$LogFile = '',
  [switch]$Prova
)

$ErrorActionPreference = 'Continue'

# ---------------------------------------------------------------
# Log: sempre fuori dalla cartella dell'app, come fa il server
# ---------------------------------------------------------------
if ([string]::IsNullOrWhiteSpace($env:LOCALAPPDATA)) {
  $CartellaDati = Join-Path $env:TEMP 'Gestione Contratti Affitto'
} else {
  $CartellaDati = Join-Path $env:LOCALAPPDATA 'Gestione Contratti Affitto'
}
if ([string]::IsNullOrWhiteSpace($LogFile)) {
  $LogFile = Join-Path $CartellaDati 'avvio-client.log'
}

function Scrivi-Log([string]$Messaggio) {
  try {
    $cartella = Split-Path -Parent $LogFile
    if ($cartella -and -not (Test-Path -LiteralPath $cartella)) {
      New-Item -ItemType Directory -Path $cartella -Force | Out-Null
    }
    # Il log non deve crescere all'infinito: oltre ~250 KB si riparte da zero.
    if ((Test-Path -LiteralPath $LogFile) -and ((Get-Item -LiteralPath $LogFile).Length -gt 262144)) {
      Remove-Item -LiteralPath $LogFile -Force -ErrorAction SilentlyContinue
    }
    # UTF-8 senza BOM: con Add-Content la prima riga del file inizierebbe
    # con un carattere invisibile che si vede aprendo il log con Notepad.
    $utf8 = New-Object System.Text.UTF8Encoding $false
    [IO.File]::AppendAllText($LogFile,
      (Get-Date).ToString('yyyy-MM-dd HH:mm:ss') + '  ' + $Messaggio + "`r`n", $utf8)
  } catch { }
}

# ---------------------------------------------------------------
# Indirizzi del PC principale (separati da virgola)
# ---------------------------------------------------------------
$Indirizzi = @()
foreach ($voce in ($Url -split ',')) {
  $v = $voce.Trim().TrimEnd('/')
  if ($v) { $Indirizzi += $v }
}
if ($Indirizzi.Count -eq 0) {
  Scrivi-Log 'ERRORE: nessun indirizzo del PC principale configurato. Rilancia "Avvio automatico altri PC.cmd" dalla cartella condivisa.'
  exit 1
}

# ---------------------------------------------------------------
# Sveglia del PC principale (Wake-on-LAN)
# ---------------------------------------------------------------
function Invia-Sveglia([string]$IndirizzoMac) {
  try {
    $m = ($IndirizzoMac -replace '[-:\. ]', '')
    if ($m.Length -ne 12) { return $false }
    $pacchetto = New-Object byte[] 102
    for ($i = 0; $i -lt 6; $i++) { $pacchetto[$i] = 255 }
    for ($i = 0; $i -lt 16; $i++) {
      for ($j = 0; $j -lt 6; $j++) {
        $pacchetto[6 + $i * 6 + $j] = [Convert]::ToByte($m.Substring($j * 2, 2), 16)
      }
    }
    $udp = New-Object System.Net.Sockets.UdpClient
    $udp.EnableBroadcast = $true
    $udp.Connect([System.Net.IPAddress]::Broadcast, 9)
    $udp.Send($pacchetto, 102) | Out-Null
    $udp.Close()
    return $true
  } catch { return $false }
}

# ---------------------------------------------------------------
# Controllo del programma
#   pronto   -> il server risponde e il database e' raggiungibile
#   database -> il server risponde ma MySQL non e' raggiungibile
#   assente  -> il PC principale non risponde (spento o addormentato)
# ---------------------------------------------------------------
function Controlla-Programma {
  foreach ($indirizzo in $script:Indirizzi) {
    try {
      $risposta = Invoke-RestMethod -Uri ($indirizzo + '/api/health') -TimeoutSec 3
      if ($risposta.ok) { return [pscustomobject]@{ Stato = 'pronto'; Indirizzo = $indirizzo } }
      return [pscustomobject]@{ Stato = 'database'; Indirizzo = $indirizzo }
    } catch { }
  }
  return [pscustomobject]@{ Stato = 'assente'; Indirizzo = '' }
}

$script:Indirizzi = $Indirizzi
$scadenza = (Get-Date).AddMinutes($Minuti)
$svegliaInviata = $false
$tentativo = 0

Scrivi-Log ('Avvio automatico: controllo ' + ($Indirizzi -join ', ') +
  ' (attendo al massimo ' + $Minuti + ' minuti).')

while ($true) {
  $tentativo++
  $inizioTentativo = Get-Date
  $esito = Controlla-Programma

  if ($esito.Stato -eq 'pronto') {
    if ($Prova) {
      Scrivi-Log ('Programma pronto su ' + $esito.Indirizzo + ': pagina aperta. (prova: browser non aperto)')
    } else {
      Scrivi-Log ('Programma pronto su ' + $esito.Indirizzo + ': apro la pagina.')
      Start-Process $esito.Indirizzo
    }
    exit 0
  }

  if ($esito.Stato -eq 'database') {
    if ($Prova) {
      Scrivi-Log ('Il programma risponde su ' + $esito.Indirizzo + ' ma il database non e'' raggiungibile. (prova: browser non aperto)')
    } else {
      Scrivi-Log ('Il programma risponde su ' + $esito.Indirizzo + ' ma il database non e'' raggiungibile: apro la pagina, l''app mostra il problema.')
      Start-Process $esito.Indirizzo
    }
    exit 0
  }

  if ((Get-Date) -ge $scadenza) { break }

  if (-not $svegliaInviata -and $Mac) {
    if (Invia-Sveglia $Mac) {
      Scrivi-Log ('Il PC principale non risponde: inviata la sveglia (Wake-on-LAN) a ' + $Mac + '.')
    } else {
      Scrivi-Log 'Il PC principale non risponde e la sveglia (Wake-on-LAN) non e'' partita.'
    }
    $svegliaInviata = $true
  }

  # L'attesa e' di "Intervallo" secondi COMPLESSIVI tra un tentativo e l'altro:
  # il tempo speso nel controllo (fino a 3 secondi per indirizzo) viene tolto,
  # cosi' i tentativi restano davvero ogni 10 secondi.
  $attesa = $Intervallo - [int]((Get-Date) - $inizioTentativo).TotalSeconds
  if ($attesa -lt 1) { $attesa = 1 }
  Scrivi-Log ('Tentativo ' + $tentativo + ': il programma non risponde, riprovo tra ' +
    $attesa + ' secondi.')
  Start-Sleep -Seconds $attesa
}

Scrivi-Log ('Il programma non e'' raggiungibile dopo ' + $Minuti +
  ' minuti: nessuna pagina aperta. Controlla che il PC principale sia acceso.')
exit 1
