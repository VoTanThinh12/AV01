@echo off
cd /d "%~dp0"
".venv\Scripts\python.exe" ai\plate_fast.py
if errorlevel 1 pause
