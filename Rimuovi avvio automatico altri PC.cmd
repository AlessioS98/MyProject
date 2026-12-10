@echo off
rem ============================================================
rem  Gestione Contratti di Affitto - Disattiva l'avvio automatico
rem  (PC ESTERNI)
rem
rem  Doppio clic qui per togliere l'avvio automatico installato con
rem  "Avvio automatico altri PC.cmd": questo PC non aprira' piu' il
rem  programma da solo a ogni accesso a Windows.
rem
rem  Questa e' solo una scorciatoia: fa la stessa cosa di
rem  "Avvio automatico altri PC.cmd rimuovi"
rem ============================================================
setlocal EnableExtensions

call "%~dp0Avvio automatico altri PC.cmd" rimuovi
exit /b %errorlevel%
