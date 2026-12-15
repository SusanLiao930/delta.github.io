# 自架伺服器部署

這個網站是純靜態網站（HTML / JS / 圖片 / 影片，約 65 MB），**不需要資料庫，也不需要寫後端程式**。
所謂「後端」就是一台 24 小時開機、有公網 IP 的 Linux 主機，上面跑 Nginx 把檔案送給瀏覽器。
這個資料夾（`_deploy`）裡的工具會幫你把網站裝上去，它本身不會被上傳。

| 檔案 | 用途 |
|---|---|
| `deploy.ps1` | 在這台電腦執行：設定伺服器、上傳網站 |
| `server-setup.sh` | 伺服器初次設定（deploy.ps1 會自動上傳並執行） |
| `nginx-site.conf` | 伺服器的網站設定（壓縮、快取、影片拖拉） |
| `local-test.ps1` | 在自己電腦用同一份設定先跑起來看 |

---

## 1. 準備一台伺服器（擇一）

| 選項 | 適合 | 要注意 |
|---|---|---|
| 公司 IT 提供的主機 | 正式上線 | 請 IT 給：IP、SSH 帳號密碼，並開放 80 / 443 埠 |
| 中國大陸雲主機（阿里雲 / 騰訊雲「輕量應用伺服器」） | 給大陸使用者看，速度最好 | 要用**網域**上線前必須做 ICP 備案（約 1–3 週，以公司名義）；測試期間可先直接用 IP 開 |
| 香港雲主機 | 先測試、不想等備案 | 不用備案，但從大陸連線速度較不穩 |

- 規格：1 核 2 GB、系統選 **Ubuntu 22.04 或 24.04** 就夠用。
- 開好之後，到雲端控制台的「防火牆 / 安全組」**開放 TCP 22、80、443**（最常忘記的一步）。

## 2. 第一次上線

在這台電腦開 PowerShell，進到這個資料夾：

```powershell
cd D:\Susan\China3DWeb\WebVs\BABGWorld_package_v2_china_20261215-v1-online\_deploy

# （建議）設定免密碼登入，之後就不用一直打密碼
.\deploy.ps1 -Server root@伺服器IP -SetupKey

# 安裝 Nginx 並上傳網站
.\deploy.ps1 -Server root@伺服器IP -Setup
```

完成後用瀏覽器開 `http://伺服器IP/`。

> 如果出現「因為這個系統上已停用指令碼執行」，改用：
> `powershell -ExecutionPolicy Bypass -File .\deploy.ps1 -Server root@伺服器IP -Setup`
>
> 騰訊雲的 Ubuntu 預設帳號是 `ubuntu` 不是 `root`，就寫 `ubuntu@伺服器IP`。

## 3. 之後更新網站

```powershell
.\deploy.ps1 -Server root@伺服器IP
```

要上傳其他版本的資料夾：

```powershell
.\deploy.ps1 -Server root@伺服器IP -SiteDir D:\Susan\China3DWeb\WebVs\新版本資料夾
```

每次上傳都會放到伺服器上新的 `releases/<時間>` 資料夾，傳完才一次切換，使用者不會看到傳到一半的網站。伺服器保留最近 5 版。

**退回上一版：**

```powershell
ssh root@伺服器IP "ls -1dt /var/www/babgworld/releases/*/"          # 看有哪些版本（最新在最上面）
ssh root@伺服器IP "ln -sfn /var/www/babgworld/releases/<上一版的名字> /var/www/babgworld/current"
```

## 4. 有網域之後：HTTPS

1. 大陸主機：先完成 ICP 備案。
2. 把 `nginx-site.conf` 裡的 `server_name _;` 改成你的網域，例如 `server_name www.example.com;`，再跑一次 `.\deploy.ps1 -Server root@伺服器IP -Setup`。
3. DNS 把網域指到伺服器 IP，然後在伺服器上：

```bash
apt install -y certbot python3-certbot-nginx
certbot --nginx -d www.example.com
```

憑證會自動續期。

## 5. 在自己電腦先測

```powershell
.\local-test.ps1          # 第一次會從 nginx.org 下載 Nginx for Windows（約 2 MB）
.\local-test.ps1 -Stop    # 停止
```

開 `http://localhost:8080/`。同一個網路的手機可以用畫面上顯示的 `http://本機IP:8080/`（公司網路可能會擋）。
