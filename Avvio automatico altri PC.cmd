@echo off
rem ============================================================
rem  Gestione Contratti di Affitto - Avvio automatico sui PC ESTERNI
rem
rem  Da eseguire UNA VOLTA su ogni PC che usa il programma (NON sul
rem  PC principale, che ha il suo "Installa avvio automatico.cmd").
rem
rem  Questo file viene copiato nella cartella condivisa da
rem  "Metti in rete.cmd": aprilo da li' (doppio clic) e non serve
rem  essere amministratore, perche' l'attivita' e' dell'utente.
rem
rem  Cosa fa:
rem    - copia sul PC lo script "avvio-client.ps1" (serve solo a lui);
rem    - crea un'attivita' di Windows che a ogni accesso controlla il
rem      programma sul PC principale:
rem         * se risponde, apre la pagina in pochi secondi;
rem         * se non risponde, prova a svegliare il PC principale
rem           (Wake-on-LAN) e riprova OGNI 10 SECONDI per al massimo
rem           ATTESA_MINUTI minuti, poi apre la pagina appena pronta.
rem
rem  Uso:  doppio clic                                    attiva (o aggiorna)
rem        "Avvio automatico altri PC.cmd" rimuovi         lo disattiva
rem        "Rimuovi avvio automatico altri PC.cmd"         lo disattiva
rem ============================================================
setlocal EnableExtensions
title Avvio automatico altri PC - Gestione Contratti di Affitto

set "AZIONE=%~1"
if "%AZIONE%"=="" set "AZIONE=installa"
rem  Nome dell'attivita' (si puo' cambiare impostandolo prima dell'avvio)
if not defined TASK_NAME set "TASK_NAME=Gestione Contratti Affitto - Altri PC"
rem  Minuti di attesa quando il PC principale non risponde
if not defined ATTESA_MINUTI set "ATTESA_MINUTI=10"
set "UTENTE=%USERDOMAIN%\%USERNAME%"

if /i "%AZIONE%"=="rimuovi" goto rimuovi

echo.
echo  ============================================
echo   Gestione Contratti di Affitto
echo   Avvio automatico su questo PC
echo  ============================================
echo.

rem ---- 1. File necessari (stanno accanto a questo file) ----
if not exist "%~dp0rete-config.cmd" goto manca_config
if not exist "%~dp0avvio-client.ps1" goto manca_script
rem  rete-config.cmd e' scritto da "Metti in rete.cmd" e contiene nome,
rem  indirizzi e scheda di rete del PC principale.
call "%~dp0rete-config.cmd"
if not defined URL_LIST goto manca_config

rem ---- 2. Copia dello script sul PC (funziona anche a cartella condivisa spenta) ----
if [%LOCALAPPDATA%]==[] goto usa_temp
set "DEST_DIR=%LOCALAPPDATA%\Gestione Contratti Affitto"
goto copia
:usa_temp
set "DEST_DIR=%TEMP%\Gestione Contratti Affitto"
:copia
if not exist "%DEST_DIR%\" mkdir "%DEST_DIR%" >nul 2>nul
copy /y "%~dp0avvio-client.ps1" "%DEST_DIR%\avvio-client.ps1" >nul 2>nul
if not exist "%DEST_DIR%\avvio-client.ps1" goto errore_copia
set "PS_SCRIPT=%DEST_DIR%\avvio-client.ps1"

echo  [Avvio] PC principale:  %NOME_PC%
echo  [Avvio] Indirizzi:      %URL_LIST%
if defined MAC_PC echo  [Avvio] Scheda di rete:  %MAC_PC%   (sveglia automatica attiva)
if not defined MAC_PC echo  [Avvio] Scheda di rete non rilevata: nessuna sveglia automatica.
echo  [Avvio] Script copiato in: "%PS_SCRIPT%"
echo.

rem ---- 3. Attivita' pianificata a ogni accesso a Windows ----
rem  RunLevel Limited: non serve l'amministratore, gira nella sessione
rem  dell'utente come una normale apertura del browser. La finestra di
rem  PowerShell resta nascosta (-WindowStyle Hidden).
powershell -NoProfile -ExecutionPolicy Bypass -Command "$q=[char]34; $arg='-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File '+$q+$env:PS_SCRIPT+$q+' -Url '+$q+$env:URL_LIST+$q+' -Minuti '+$env:ATTESA_MINUTI; if($env:MAC_PC){ $arg=$arg+' -Mac '+$q+$env:MAC_PC+$q }; $a=New-ScheduledTaskAction -Execute 'powershell.exe' -Argument $arg; $t=New-ScheduledTaskTrigger -AtLogOn -User $env:UTENTE; $p=New-ScheduledTaskPrincipal -UserId $env:UTENTE -LogonType Interactive -RunLevel Limited; $s=New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero); $d=New-ScheduledTask -Action $a -Trigger $t -Principal $p -Settings $s; $null=Register-ScheduledTask -TaskName $env:TASK_NAME -InputObject $d -Force"
if errorlevel 1 goto errore_task

schtasks /query /tn "%TASK_NAME%" >nul 2>nul
if errorlevel 1 goto errore_task

echo  [Avvio] Fatto: a ogni accesso a Windows questo PC apre il programma da solo.
echo  [Avvio] Se il PC principale non risponde riprova ogni 10 secondi
echo  [Avvio] per %ATTESA_MINUTI% minuti.
echo.
echo  [Avvio] Provo subito ad aprirlo, cosi' vedi se funziona...
schtasks /run /tn "%TASK_NAME%" >nul 2>nul
echo  [Avvio] Esito e orari di ogni tentativo nel file:
echo          "%DEST_DIR%\avvio-client.log"
echo.
echo  Per toglierlo: "Rimuovi avvio automatico altri PC.cmd"
echo  nella stessa cartella condivisa.
echo.
pause
exit /b 0

:manca_config
echo.
echo  [ERRORE] Manca il file "rete-config.cmd" accanto a questo file.
echo  Viene creato da "Metti in rete.cmd" sul PC principale: esegui quel
echo  file (una volta sola) e riprova da questa cartella condivisa.
echo.
pause
exit /b 1

:manca_script
echo.
echo  [ERRORE] Manca il file "avvio-client.ps1" accanto a questo file.
echo  Viene copiato da "Metti in rete.cmd" sul PC principale: esegui
echo  quel file (una volta sola) e riprova da questa cartella condivisa.
echo.
pause
exit /b 1

:errore_copia
echo.
echo  [ERRORE] Non riesco a copiare lo script in "%DEST_DIR%".
echo  Controlla i permessi della cartella, oppure chiedi a chi
echo  amministra il PC di eseguire questo file.
echo.
pause
exit /b 1

:errore_task
echo.
echo  [ERRORE] Non riesco a creare l'attivita' di Windows per l'avvio automatico.
echo  Rilancia questo file; se l'errore resta, crea l'attivita' con:
echo    %PS_SCRIPT%
echo.
pause
exit /b 1

rem ============================================================
rem  Rimozione dell'avvio automatico su questo PC
rem ============================================================
:rimuovi
echo.
echo  ============================================
echo   Gestione Contratti di Affitto
echo   Disattivo l'avvio automatico su questo PC
echo  ============================================
echo.

schtasks /query /tn "%TASK_NAME%" >nul 2>nul
if errorlevel 1 goto rimuovi_niente

schtasks /delete /tn "%TASK_NAME%" /f >nul 2>nul
schtasks /query /tn "%TASK_NAME%" >nul 2>nul
if not errorlevel 1 goto rimuovi_errore

rem  Lo script copiato in locale non serve piu': si toglie (il log resta).
if defined LOCALAPPDATA if exist "%LOCALAPPDATA%\Gestione Contratti Affitto\avvio-client.ps1" del "%LOCALAPPDATA%\Gestione Contratti Affitto\avvio-client.ps1" >nul 2>nul
if not defined LOCALAPPDATA if exist "%TEMP%\Gestione Contratti Affitto\avvio-client.ps1" del "%TEMP%\Gestione Contratti Affitto\avvio-client.ps1" >nul 2>nul

echo  [Avvio] Fatto: questo PC non apre piu' il programma da solo.
echo  [Avvio] Puoi sempre aprire la pagina a mano con "Apri Gestione Contratti.cmd".
echo.
pause
exit /b 0

:rimuovi_niente
echo  [Avvio] Non risulta attivo su questo PC: non c'e' niente da togliere.
echo.
pause
exit /b 0

:rimuovi_errore
echo  [ERRORE] L'attivita' e' ancora presente: "Gestione attivita' pianificate",
echo  cartella "Gestione Contratti Affitto - Altri PC", clic destro, Elimina.
echo.
pause
exit /b 1
