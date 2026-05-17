@echo off
ssh -t frappe@10.136.192.235 "source ~/.nvm/nvm.sh && nvm use 18 && cd ~/ShopMiniWebApp && node server.js"
pause
