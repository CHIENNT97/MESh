# SPDX-License-Identifier: GPL-3.0-or-later

include $(TOPDIR)/rules.mk

PKG_NAME:=luci-app-wifimesh
PKG_VERSION:=2.1.1
PKG_RELEASE:=1

PKG_LICENSE:=GPL-3.0-or-later
PKG_LICENSE_FILES:=LICENSE
PKG_MAINTAINER:=WiFi Mesh OpenWrt Contributors

include $(INCLUDE_DIR)/package.mk

define Package/luci-app-wifimesh
  SECTION:=luci
  CATEGORY:=LuCI
  SUBMENU:=3. Applications
  TITLE:=Simple WiFi Mesh Manager (mt_wifi & mac80211)
  PKGARCH:=all
  DEPENDS:=+luci-base +rpcd-mod-ucode +ucode +ucode-mod-fs +ucode-mod-log +ucode-mod-socket +ucode-mod-ubus +ucode-mod-uci +ucode-mod-uloop
endef

define Package/luci-app-wifimesh/description
  Lightweight, easy-to-use WiFi Mesh management app and daemon for OpenWrt/ImmortalWrt.
  Supports both MediaTek mt_wifi (ApCli/iwpriv) and standard mac80211 (WDS/hostapd) routers
  with 802.11k/v/r roaming, wireless/wired backhaul discovery, and live SVG topology.
endef

define Package/luci-app-wifimesh/conffiles
/etc/config/wifimesh
endef

define Build/Prepare
endef

define Build/Configure
endef

define Build/Compile
endef

define Package/luci-app-wifimesh/install
	$(INSTALL_DIR) $(1)/etc/config $(1)/etc/init.d $(1)/etc/uci-defaults
	$(INSTALL_CONF) ./src/etc/config/wifimesh $(1)/etc/config/wifimesh
	$(INSTALL_BIN) ./src/etc/init.d/wifimesh $(1)/etc/init.d/wifimesh
	$(INSTALL_BIN) ./src/etc/uci-defaults/99-wifimesh $(1)/etc/uci-defaults/99-wifimesh

	$(INSTALL_DIR) $(1)/usr/lib/wifimesh $(1)/usr/libexec $(1)/usr/sbin
	$(INSTALL_DATA) ./src/usr/lib/wifimesh/crypto.uc $(1)/usr/lib/wifimesh/crypto.uc
	$(INSTALL_DATA) ./src/usr/lib/wifimesh/driver.uc $(1)/usr/lib/wifimesh/driver.uc
	$(INSTALL_DATA) ./src/usr/lib/wifimesh/proto.uc $(1)/usr/lib/wifimesh/proto.uc
	$(INSTALL_BIN) ./src/usr/libexec/wifimesh-scan $(1)/usr/libexec/wifimesh-scan
	$(INSTALL_BIN) ./src/usr/sbin/wifimeshd $(1)/usr/sbin/wifimeshd

	$(INSTALL_DIR) $(1)/usr/share/luci/menu.d $(1)/usr/share/rpcd/acl.d $(1)/usr/share/rpcd/ucode
	$(INSTALL_DATA) ./src/usr/share/luci/menu.d/luci-app-wifimesh.json $(1)/usr/share/luci/menu.d/luci-app-wifimesh.json
	$(INSTALL_DATA) ./src/usr/share/rpcd/acl.d/luci-app-wifimesh.json $(1)/usr/share/rpcd/acl.d/luci-app-wifimesh.json
	$(INSTALL_DATA) ./src/usr/share/rpcd/ucode/luci.wifimesh $(1)/usr/share/rpcd/ucode/luci.wifimesh

	$(INSTALL_DIR) $(1)/www/luci-static/resources/wifimesh $(1)/www/luci-static/resources/view/wifimesh
	$(INSTALL_DATA) ./src/www/luci-static/resources/wifimesh/wifimesh.css $(1)/www/luci-static/resources/wifimesh/wifimesh.css
	$(INSTALL_DATA) ./src/www/luci-static/resources/wifimesh/scanner.js $(1)/www/luci-static/resources/wifimesh/scanner.js
	$(INSTALL_DATA) ./src/www/luci-static/resources/view/wifimesh/main.js $(1)/www/luci-static/resources/view/wifimesh/main.js
	$(INSTALL_DATA) ./src/www/luci-static/resources/view/wifimesh/topology.js $(1)/www/luci-static/resources/view/wifimesh/topology.js
	$(INSTALL_DATA) ./src/www/luci-static/resources/view/wifimesh/advanced.js $(1)/www/luci-static/resources/view/wifimesh/advanced.js
endef

define Package/luci-app-wifimesh/postinst
#!/bin/sh
[ -n "$${IPKG_INSTROOT}" ] && exit 0
[ -x /etc/uci-defaults/99-wifimesh ] && /etc/uci-defaults/99-wifimesh && rm -f /etc/uci-defaults/99-wifimesh
exit 0
endef

define Package/luci-app-wifimesh/prerm
#!/bin/sh
[ -n "$${IPKG_INSTROOT}" ] && exit 0
/etc/init.d/wifimesh stop >/dev/null 2>&1
/etc/init.d/wifimesh disable >/dev/null 2>&1
rm -f /tmp/wifimesh_state.json /tmp/wifimesh_state.json.tmp /tmp/wifimesh_scan.json /tmp/wifimesh_scan.json.tmp
exit 0
endef

$(eval $(call BuildPackage,luci-app-wifimesh))
