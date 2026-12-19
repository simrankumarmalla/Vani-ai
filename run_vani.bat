@echo off
chcp 65001 >nul
title VANI - AI Life Partner
cd /d "%~dp0"
node backend\cli.js %*
if errorlevel 1 pause

