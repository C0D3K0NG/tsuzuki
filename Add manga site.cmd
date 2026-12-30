@echo off
where pythonw >nul 2>nul || (echo Python is needed. Install it from python.org, then try again.& pause & exit /b 1)
start "" pythonw -B "%~dp0tools\site_manager.pyw"
