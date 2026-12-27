@echo off
chcp 65001 >nul
title Atualizar o Wish Prompt
node "%~dp0scripts\atualizar.ts" %*
echo.
pause
