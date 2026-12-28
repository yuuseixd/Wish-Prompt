@echo off
chcp 65001 >nul
title Update Wish Prompt
node "%~dp0scripts\update.ts" %*
echo.
pause
