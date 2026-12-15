'use strict';
'require view';
'require form';
'require uci';
'require rpc';
'require ui';
'require wifimesh.scanner as wmScanner';

var callApplyConfig = rpc.declare({
	object: 'luci.wifimesh',
	method: 'applyConfig',
	expect: {}
});

var callGetStatus = rpc.declare({
	object: 'luci.wifimesh',
	method: 'getStatus',
	expect: {}
});

var callGetLogs = rpc.declare({
	object: 'luci.wifimesh',
	method: 'getLogs',
	expect: {}
});

var callRestartService = rpc.declare({
	object: 'luci.wifimesh',
	method: 'restartService',
	expect: {}
});

function ensureCss() {
	if (!document.getElementById('wifimesh-css')) {
		document.head.appendChild(E('link', {
			id: 'wifimesh-css',
			rel: 'stylesheet',
			href: L.resource('wifimesh/wifimesh.css')
		}));
	}
}

function setFormInputValue(section, option, value) {
	var widgetId = 'widget.cbid.wifimesh.' + section + '.' + option;
	var input = document.getElementById(widgetId);
	if (!input) {
		var container = document.getElementById('cbid.wifimesh.' + section + '.' + option);
		if (container)
			input = container.querySelector('input, select');
	}
	if (input) {
		input.value = value;
		input.dispatchEvent(new Event('change', { bubbles: true }));
		input.dispatchEvent(new Event('input', { bubbles: true }));
	}
}

return view.extend({
	load: function() {
		return Promise.all([
			uci.load('wifimesh'),
			L.resolveDefault(callGetStatus(), {}),
			L.resolveDefault(callGetLogs(), { logs: '' })
		]);
	},

	refreshLogs: function() {
		return L.resolveDefault(callGetLogs(), { logs: '' }).then(function(res) {
			var box = document.getElementById('wm-logs-content');
			if (box)
				box.textContent = (res && res.logs && res.logs.trim()) ? res.logs : _('Chưa có nhật ký nào từ wifimeshd.');
		});
	},

	render: function(data) {
		var self = this;
		ensureCss();

		var status = data[1] || {};
		var logRes = data[2] || {};
		var mainCfg = (status.config && status.config.main) || {};
		var local = status.local || {};

		var m, s, o;
		m = new form.Map('wifimesh', _('Cài đặt WiFi Mesh nâng cao'),
			_('Chỉnh chi tiết kênh phát, độ rộng băng thông, Backhaul ẩn chuyên dụng, ngưỡng RSSI chuyển vùng 802.11k/v/r và nhật ký hệ thống.'));

		/* 1. Chung */
		s = m.section(form.NamedSection, 'main', 'wifimesh', _('1. Hệ thống & Giao thức Mesh'));

		o = s.option(form.Flag, 'enabled', _('Bật dịch vụ wifimeshd'));
		o.default = o.enabled;
		o.rmempty = false;

		o = s.option(form.ListValue, 'role', _('Vai trò'));
		o.value('controller', _('Router Chính (Controller)'));
		o.value('agent', _('Cục Phụ (Agent)'));
		o.default = 'controller';

		o = s.option(form.Value, 'mesh_id', _('Mesh ID (Tên cụm)'));
		o.default = 'HomeMesh';

		o = s.option(form.Value, 'mesh_key', _('Mã ghép Mesh (PIN / Key)'));
		o.default = '123456';

		o = s.option(form.Value, 'controller_ip', _('IP Router Chính (tùy chọn)'));
		o.datatype = 'ip4addr';
		o.optional = true;
		o.depends('role', 'agent');

		o = s.option(form.Flag, 'auto_sync', _('Tự đồng bộ từ Router Chính'));
		o.default = o.enabled;
		o.depends('role', 'agent');

		o = s.option(form.Value, 'heartbeat_interval', _('Chu kỳ Heartbeat (giây)'));
		o.datatype = 'range(3,60)';
		o.default = '10';

		/* 2. Kênh & Sóng WiFi */
		s = m.section(form.NamedSection, 'wifi', 'wifi', _('2. Kênh phát, Độ rộng & Quốc gia'));

		o = s.option(form.ListValue, 'channel_2g', _('Kênh 2.4 GHz'));
		o.value('auto', _('Tự động'));
		['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12', '13'].forEach(function(ch) { o.value(ch, 'CH ' + ch); });
		o.default = 'auto';

		o = s.option(form.ListValue, 'htmode_2g', _('Băng thông 2.4 GHz'));
		o.value('HE40', 'HE40 (WiFi 6 - 40MHz)');
		o.value('HE20', 'HE20 (WiFi 6 - 20MHz)');
		o.value('HT40', 'HT40 (40MHz)');
		o.value('HT20', 'HT20 (20MHz)');
		o.default = 'HE40';

		o = s.option(form.ListValue, 'channel_5g', _('Kênh 5 GHz'));
		o.value('auto', _('Tự động'));
		['36', '40', '44', '48', '52', '56', '60', '64', '149', '153', '157', '161', '165'].forEach(function(ch) { o.value(ch, 'CH ' + ch); });
		o.default = '36';

		o = s.option(form.ListValue, 'htmode_5g', _('Băng thông 5 GHz'));
		o.value('HE160', 'HE160 (WiFi 6 - 160MHz)');
		o.value('HE80', 'HE80 (WiFi 6 - 80MHz)');
		o.value('HE40', 'HE40 (40MHz)');
		o.value('VHT80', 'VHT80 (WiFi 5 - 80MHz)');
		o.default = 'HE160';

		o = s.option(form.ListValue, 'country', _('Mã quốc gia'));
		o.value('VN', 'VN - Việt Nam');
		o.value('CN', 'CN - Trung Quốc');
		o.value('US', 'US - Mỹ');
		o.value('SG', 'SG - Singapore');
		o.value('JP', 'JP - Nhật Bản');
		o.default = 'VN';

		o = s.option(form.Flag, 'hidden', _('Ẩn tên WiFi (Hide SSID)'));
		o.default = o.disabled;

		/* 3. Backhaul chi tiết */
		s = m.section(form.NamedSection, 'backhaul', 'backhaul', _('3. Backhaul chi tiết'));

		o = s.option(form.ListValue, 'mode', _('Kiểu kết nối Backhaul'));
		o.value('ethernet', _('Dây mạng LAN'));
		o.value('wireless', _('Không dây (ApCli / WDS)'));
		o.default = 'ethernet';

		o = s.option(form.ListValue, 'band', _('Băng tần Backhaul không dây'));
		o.value('5g', '5 GHz');
		o.value('2g', '2.4 GHz');
		o.default = '5g';

		o = s.option(form.Button, '_scan_bh', _('Dò WiFi Backhaul'));
		o.inputtitle = _('Dò WiFi (2.4G + 5G)');
		o.inputstyle = 'find';
		o.depends('mode', 'wireless');
		o.onclick = function() {
			wmScanner.openScanModal({
				band: 'all',
				actionLabel: _('Chọn'),
				onSelect: function(ap) {
					setFormInputValue('backhaul', 'ssid', ap.ssid || '');
					setFormInputValue('backhaul', 'bssid', ap.bssid || '');
					setFormInputValue('backhaul', 'encryption', ap.encryption || 'psk2');
					if (ap.band === '2g' || ap.band === '5g')
						setFormInputValue('backhaul', 'band', ap.band);
					if (ap.channel && ap.channel > 0)
						setFormInputValue('backhaul', 'channel', String(ap.channel));
				}
			});
		};

		o = s.option(form.Value, 'ssid', _('SSID Backhaul'));
		o.depends('mode', 'wireless');

		o = s.option(form.Value, 'bssid', _('BSSID Backhaul (tùy chọn)'));
		o.datatype = 'macaddr';
		o.optional = true;
		o.depends('mode', 'wireless');

		o = s.option(form.Value, 'channel', _('Kênh Backhaul'));
		o.datatype = 'uinteger';
		o.optional = true;
		o.depends('mode', 'wireless');

		o = s.option(form.ListValue, 'encryption', _('Bảo mật Backhaul'));
		o.value('psk2', 'WPA2-PSK');
		o.value('sae-mixed', 'WPA2/WPA3');
		o.value('sae', 'WPA3-SAE');
		o.value('none', 'Không mật khẩu');
		o.default = 'psk2';
		o.depends('mode', 'wireless');

		o = s.option(form.Value, 'key', _('Mật khẩu Backhaul'));
		o.password = true;
		o.depends('mode', 'wireless');

		o = s.option(form.Flag, 'dedicated_bh', _('Phát SSID Backhaul ẩn riêng (Router Chính)'));
		o.default = o.disabled;

		o = s.option(form.Value, 'bh_ssid', _('Tên SSID Backhaul ẩn'));
		o.default = 'HomeMesh-BH';
		o.depends('dedicated_bh', '1');

		o = s.option(form.Value, 'bh_key', _('Mật khẩu SSID Backhaul ẩn'));
		o.password = true;
		o.depends('dedicated_bh', '1');

		o = s.option(form.Flag, 'agent_bridge_mode', _('Tự tắt DHCP trên Cục Phụ (Bridge Mode)'));
		o.default = o.enabled;

		/* 4. Roaming */
		s = m.section(form.NamedSection, 'roaming', 'roaming', _('4. Chuyển vùng 802.11k/v/r & Ngưỡng RSSI'));

		o = s.option(form.Flag, 'ieee80211r', _('802.11r (Fast Transition)'));
		o.default = o.enabled;

		o = s.option(form.Value, 'mobility_domain', _('Mobility Domain (4 hex)'));
		o.default = '4f57';
		o.depends('ieee80211r', '1');

		o = s.option(form.Flag, 'ieee80211k', _('802.11k (Neighbor Report)'));
		o.default = o.enabled;

		o = s.option(form.Flag, 'ieee80211v', _('802.11v (BSS Transition)'));
		o.default = o.enabled;

		o = s.option(form.Flag, 'band_steering', _('Band Steering (Ưu tiên 5G)'));
		o.default = o.enabled;

		o = s.option(form.Value, 'kick_rssi', _('Ngưỡng chuyển vùng khi sóng yếu (dBm, 0 = tắt)'));
		o.default = '-75';
		o.datatype = 'range(-100,0)';

		o = s.option(form.Value, 'assoc_rssi', _('Ngưỡng từ chối kết nối yếu (dBm, 0 = tắt)'));
		o.default = '-78';
		o.datatype = 'range(-100,0)';

		o = s.option(form.Flag, 'single_node_guard', _('Không đá thiết bị yếu khi chỉ có 1 cục Online'));
		o.default = o.enabled;

		var infoAndLogCard = E('div', { 'class': 'wm-card', 'style': 'margin-top:16px;' }, [
			E('h3', { 'class': 'wm-card-title' }, [
				E('span', {}, _('Cài đặt nhanh cho Cục Phụ & Nhật ký')),
				E('div', { 'class': 'wm-actions' }, [
					E('button', {
						'class': 'btn cbi-button cbi-button-action',
						'click': function() { self.refreshLogs(); }
					}, _('Làm mới nhật ký')),
					E('button', {
						'class': 'btn cbi-button cbi-button-negative',
						'click': function() {
							callRestartService().then(function(r) {
								ui.addNotification(null, E('p', (r && r.ok) ? _('Đã khởi động lại dịch vụ Mesh.') : _('Khởi động lại thất bại.')), 'info');
								setTimeout(function() { self.refreshLogs(); }, 1000);
							});
						}
					}, _('Khởi động lại dịch vụ'))
				])
			]),
			E('p', { 'style': 'margin-top:0;font-size:0.88rem;' }, [
				E('strong', {}, _('Thông số cụm hiện tại: ')),
				'Mesh ID = ', E('code', {}, mainCfg.mesh_id || 'HomeMesh'),
				' • Mã PIN = ', E('code', {}, mainCfg.mesh_key || '123456'),
				' • Driver = ', E('code', {}, local.driver || 'mtwifi'),
				E('br'),
				E('strong', {}, _('Lệnh cài trên router OpenWrt/ImmortalWrt phụ: ')),
				E('code', {}, 'opkg update && opkg install ucode ucode-mod-fs ucode-mod-log ucode-mod-socket ucode-mod-ubus ucode-mod-uci ucode-mod-uloop rpcd-mod-ucode && opkg install /tmp/luci-app-wifimesh_2.1.1-1_all.ipk')
			]),
			E('pre', { 'id': 'wm-logs-content', 'class': 'wm-log-box' },
				(logRes.logs && logRes.logs.trim()) ? logRes.logs : _('Chưa có nhật ký nào từ wifimeshd.'))
		]);

		return m.render().then(function(mapEl) {
			return E('div', { 'class': 'wm-wrap' }, [ mapEl, infoAndLogCard ]);
		});
	},

	handleSaveApply: function(ev) {
		return this.handleSave(ev).then(function() {
			return uci.apply();
		}).then(function() {
			ui.changes.setIndicator(0);
			ui.showModal(_('Đang áp dụng cấu hình Mesh'), [
				E('p', { 'class': 'spinning' }, _('Đang cập nhật WiFi và đồng bộ các Cục Phụ...'))
			]);
			return callApplyConfig();
		}).then(function(res) {
			ui.hideModal();
			if (res && res.ok)
				ui.addNotification(null, E('p', _('Đã áp dụng cấu hình Mesh v%d!').format(res.config_version || 1)), 'info');
			else
				ui.addNotification(null, E('p', _('Áp dụng thất bại: %s').format((res && res.error) || 'Unknown')), 'error');
		}).catch(function(err) {
			ui.hideModal();
			ui.addNotification(null, E('p', _('Lỗi: %s').format(err.message || err)), 'error');
		});
	}
});
