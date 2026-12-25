@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo 正在啟動高雄輕軌模擬器本機伺服器 (http://127.0.0.1:8765)...
start "" "http://127.0.0.1:8765/"
python -m http.server 8765 --bind 127.0.0.1 --directory "%~dp0web"
pause
