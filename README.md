# luci-app-wifimesh (v2.1.1)

Ứng dụng quản lý **WiFi Mesh đơn giản, dễ dùng** cho **ImmortalWrt / OpenWrt 24.10+**, hỗ trợ đồng thời modem/router dùng driver **MediaTek `mt_wifi`** (`ZX7981PG`, `MT798x`) và **`mac80211`** (`mt76`, `ath10k`, `ath11k`).

## Tính năng & Giao diện 3 Tab (`Network → WiFi Mesh`)
- **Thiết lập Mesh**: Chọn vai trò **Router Chính** hoặc **Cục Mesh Phụ**, đặt Tên WiFi / Mật khẩu / Mã PIN (`123456`), **Dò WiFi Router Chính (2.4G + 5G)** hoặc kích hoạt qua **dây LAN** chỉ với 1 chạm.
- **Sơ đồ Mesh**: Cây kết nối Topology SVG trực quan (dây LAN / WiFi không dây kèm RSSI), thẻ quản lý từng cục Mesh (Ping / Đồng bộ / Mở LuCI / Reboot) và danh sách thiết bị đang kết nối.
- **Nâng cao & Nhật ký**: Tùy chỉnh kênh, băng thông `HE160`/`HE80`, Backhaul ẩn chuyên dụng, ngưỡng RSSI chuyển vùng `802.11k/v/r` và xem syslog `wifimeshd`.

---

## Cách 1: Cài trực tiếp qua SSH trên modem (từ GitHub)

SSH vào modem (`ssh root@192.168.6.1`) rồi chạy lệnh (thay `<USER>/<REPO>` bằng repo GitHub của bạn):

```sh
curl -fsSL https://raw.githubusercontent.com/<USER>/<REPO>/main/install.sh | REPO=<USER>/<REPO> sh
```

Hoặc dùng `wget`:
```sh
wget -qO- https://raw.githubusercontent.com/<USER>/<REPO>/main/install.sh | REPO=<USER>/<REPO> sh
```

Gỡ cài đặt:
```sh
curl -fsSL https://raw.githubusercontent.com/<USER>/<REPO>/main/install.sh | sh -s -- --uninstall
```

---

## Cách 2: Đẩy từ máy tính Windows vào modem qua SSH

Trên máy Windows đã kết nối tới modem (`192.168.6.1` hoặc IP cục phụ):
```powershell
.\deploy-ssh.ps1 -Target 192.168.6.1
```
Thêm `-Rebuild` nếu vừa sửa code và muốn build lại `.ipk` trước khi đẩy:
```powershell
.\deploy-ssh.ps1 -Target 192.168.6.1 -Rebuild
```

---

## Cách 3: Tích hợp vào mã nguồn Build OpenWrt / ImmortalWrt

Repo đã có sẵn [`Makefile`](Makefile) chuẩn OpenWrt (`BuildPackage`). Bạn có thể tích hợp theo 1 trong 2 cách:

### A. Thêm vào `feeds.conf.default` (khuyên dùng cho GitHub Actions / SDK)
Thêm dòng sau vào `feeds.conf.default` của cây build OpenWrt/ImmortalWrt:
```text
src-git wifimesh https://github.com/<USER>/<REPO>.git;main
```
Sau đó cập nhật feed và bật gói:
```sh
./scripts/feeds update wifimesh
./scripts/feeds install -a -p wifimesh
echo "CONFIG_PACKAGE_luci-app-wifimesh=y" >> .config
make defconfig
```

### B. Clone thẳng vào thư mục `package/`
```sh
git clone --depth 1 https://github.com/<USER>/<REPO>.git package/luci-app-wifimesh
make menuconfig   # LuCI -> 3. Applications -> <*> luci-app-wifimesh
make package/luci-app-wifimesh/compile V=s
```

---

## Đẩy mã nguồn lên GitHub

Tạo repo trống trên GitHub (ví dụ `luci-app-wifimesh`), rồi chạy tại thư mục này:
```powershell
git remote add origin https://github.com/<USER>/luci-app-wifimesh.git
git push -u origin main
```
