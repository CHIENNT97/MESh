'use strict';
'require view';
'require rpc';
'require ui';
'require poll';
'require dom';
'require wifimesh.scanner as wmScanner';

var callGetStatus = rpc.declare({
	object: 'luci.wifimesh',
	method: 'getStatus',
	expect: {}
});

var callQuickController = rpc.declare({
	object: 'luci.wifimesh',
	method: 'quickSetupController',
	params: [ 'ssid', 'unified_ssid', 'ssid_2g', 'ssid_5g', 'encryption', 'key', 'mesh_key', 'roaming_auto' ],
	expect: {}
});

var callQuickAgentWired = rpc.declare({
	object: 'luci.wifimesh',
	method: 'quickSetupAgentWired',
	params: [ 'mesh_key', 'controller_ip', 'bridge_mode' ],
	expect: {}
});

var callSyncAllNodes = rpc.declare({
	object: 'luci.wifimesh',
	method: 'syncAllNodes',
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

function genPin6() {
	return String(Math.floor(100000 + Math.random() * 900000));
}

function copyText(text, label) {
	if (navigator.clipboard && navigator.clipboard.writeText) {
		navigator.clipboard.writeText(text).then(function() {
			ui.addNotification(null, E('p', _('Đã sao chép %s!').format(label)), 'info');
		});
	} else {
		var ta = document.createElement('textarea');
		ta.value = text;
		document.body.appendChild(ta);
		ta.select();
		document.execCommand('copy');
		document.body.removeChild(ta);
		ui.addNotification(null, E('p', _('Đã sao chép %s!').format(label)), 'info');
	}
}

return view.extend({
	load: function() {
		return L.resolveDefault(callGetStatus(), {});
	},

	handleSyncAll: function() {
		var self = this;
		ui.showModal(_('Đồng bộ toàn mạng Mesh'), [
			E('p', { 'class': 'spinning' }, _('Đang đồng bộ WiFi & Roaming tới các Cục Phụ...'))
		]);
		callSyncAllNodes().then(function(res) {
			ui.hideModal();
			if (res && res.ok) {
				var list = res.synced_nodes || [];
				if (list.length === 0)
					ui.addNotification(null, E('p', _('Chưa có Cục Phụ nào đang online để đồng bộ.')), 'info');
				else {
					var okCnt = list.filter(function(x) { return x.ok; }).length;
					ui.addNotification(null, E('p', _('Đã đồng bộ %d/%d Cục Phụ.').format(okCnt, list.length)), 'info');
				}
				self.refreshHeader();
			} else {
				ui.addNotification(null, E('p', _('Đồng bộ thất bại: %s').format((res && res.error) || 'Lỗi')), 'error');
			}
		});
	},

	refreshHeader: function() {
		var self = this;
		return L.resolveDefault(callGetStatus(), {}).then(function(data) {
			self.updateHeader(data);
		});
	},

	updateHeader: function(data) {
		if (!data || !data.local)
			return;
		var local = data.local;
		var summary = data.summary || {};

		var statusEl = document.getElementById('wm-header-badges');
		if (statusEl) {
			DOM.content(statusEl, [
				E('span', { 'class': 'wm-badge ' + (data.running ? 'wm-badge-ok' : 'wm-badge-err') },
					data.running ? _('● Mesh đang chạy') : _('○ Mesh đã tắt')),
				E('span', { 'class': 'wm-badge ' + (local.role === 'controller' ? 'wm-badge-ok' : 'wm-badge-info') },
					local.role === 'controller' ? _('Router Chính') : _('Cục Phụ')),
				E('span', { 'class': 'wm-badge wm-badge-info' },
					(summary.online_nodes || 1) + ' cục Online • ' + (summary.total_clients || 0) + ' thiết bị')
			]);
		}

		var syncBtn = document.getElementById('wm-btn-sync-all');
		if (syncBtn)
			syncBtn.style.display = (local.role === 'controller') ? '' : 'none';
	},

	buildEasySetupCard: function(data) {
		var self = this;
		var cfg = (data && data.config) || {};
		var mainCfg = cfg.main || {};
		var wifiCfg = cfg.wifi || {};
		var bhCfg = cfg.backhaul || {};
		var roamCfg = cfg.roaming || {};

		var selectedRole = (mainCfg.role === 'agent') ? 'agent' : 'controller';
		var splitSsid = (wifiCfg.unified_ssid === '0');

		var ctrlCard = E('button', {
			'type': 'button',
			'class': 'wm-role-card' + (selectedRole === 'controller' ? ' active' : '')
		}, [
			E('div', { 'class': 'wm-role-title' }, _('🏠 Router Chính (Phát Mesh)')),
			E('div', { 'class': 'wm-role-desc' }, _('Modem chính có Internet / 5G. Tạo tên WiFi Mesh chung và quản lý các Cục Phụ.'))
		]);

		var agentCard = E('button', {
			'type': 'button',
			'class': 'wm-role-card' + (selectedRole === 'agent' ? ' active' : '')
		}, [
			E('div', { 'class': 'wm-role-title' }, _('📡 Cục Mesh Phụ (Mở rộng sóng)')),
			E('div', { 'class': 'wm-role-desc' }, _('Dùng để mở rộng vùng phủ sóng bằng WiFi (không dây) hoặc cắm dây LAN từ Router Chính.'))
		]);

		/* --- Controller inputs --- */
		var ssidUnifiedInput = E('input', {
			'type': 'text',
			'class': 'cbi-input-text',
			'value': wifiCfg.ssid || wifiCfg.ssid_5g || 'HomeMesh',
			'placeholder': 'HomeMesh'
		});
		var ssid2gInput = E('input', {
			'type': 'text',
			'class': 'cbi-input-text',
			'value': wifiCfg.ssid_2g || 'HomeMesh-2.4G'
		});
		var ssid5gInput = E('input', {
			'type': 'text',
			'class': 'cbi-input-text',
			'value': wifiCfg.ssid_5g || 'HomeMesh-5G'
		});
		var splitCb = E('input', {
			'type': 'checkbox',
			'checked': splitSsid
		});

		var unifiedRow = E('div', { 'class': 'wm-field', 'style': splitSsid ? 'display:none;' : '' }, [
			E('label', {}, _('Tên WiFi Mesh (dùng chung 2.4G + 5G)')),
			ssidUnifiedInput
		]);
		var splitRow = E('div', { 'class': 'wm-easy-form', 'style': splitSsid ? '' : 'display:none;' }, [
			E('div', { 'class': 'wm-field' }, [ E('label', {}, _('Tên WiFi 2.4 GHz')), ssid2gInput ]),
			E('div', { 'class': 'wm-field' }, [ E('label', {}, _('Tên WiFi 5 GHz')), ssid5gInput ])
		]);

		splitCb.addEventListener('change', function() {
			var on = !!splitCb.checked;
			unifiedRow.style.display = on ? 'none' : '';
			splitRow.style.display = on ? '' : 'none';
		});

		var encSelect = E('select', { 'class': 'cbi-input-select' }, [
			E('option', { 'value': 'psk2' }, _('WPA2-PSK (Khuyên dùng)')),
			E('option', { 'value': 'sae-mixed' }, _('WPA2 / WPA3')),
			E('option', { 'value': 'sae' }, _('WPA3-SAE')),
			E('option', { 'value': 'none' }, _('Không mật khẩu (Mở)'))
		]);
		encSelect.value = wifiCfg.encryption || 'psk2';

		var pwdInput = E('input', {
			'type': 'password',
			'class': 'cbi-input-text',
			'value': wifiCfg.key || '12345678',
			'placeholder': _('Tối thiểu 8 ký tự...')
		});
		var eyeBtn = E('button', {
			'type': 'button',
			'class': 'btn cbi-button',
			'click': function() {
				var show = (pwdInput.type === 'password');
				pwdInput.type = show ? 'text' : 'password';
				eyeBtn.textContent = show ? _('Ẩn') : _('Hiện');
			}
		}, _('Hiện'));

		var pwdField = E('div', { 'class': 'wm-field', 'style': (encSelect.value === 'none') ? 'display:none;' : '' }, [
			E('label', {}, _('Mật khẩu WiFi')),
			E('div', { 'class': 'wm-input-group' }, [ pwdInput, eyeBtn ])
		]);
		encSelect.addEventListener('change', function() {
			pwdField.style.display = (encSelect.value === 'none') ? 'none' : '';
		});

		var ctrlPinInput = E('input', {
			'type': 'text',
			'class': 'cbi-input-text wm-mono',
			'value': mainCfg.mesh_key || '123456',
			'placeholder': '123456'
		});

		var roamCb = E('input', {
			'type': 'checkbox',
			'checked': (roamCfg.ieee80211r !== '0' && roamCfg.ieee80211k !== '0')
		});

		var agentPinInput = E('input', {
			'type': 'text',
			'class': 'cbi-input-text wm-mono',
			'value': mainCfg.mesh_key || '123456',
			'placeholder': '123456'
		});
		var agentCtrlIpInput = E('input', {
			'type': 'text',
			'class': 'cbi-input-text wm-mono',
			'value': mainCfg.controller_ip || '',
			'placeholder': _('Để trống để tự tìm')
		});
		var bridgeCb = E('input', {
			'type': 'checkbox',
			'checked': (bhCfg.agent_bridge_mode !== '0')
		});

		var ctrlPanel = E('div', { 'style': (selectedRole === 'controller') ? '' : 'display:none;' }, [
			unifiedRow,
			splitRow,
			E('div', { 'style': 'margin:8px 0 4px 0;' }, [
				E('label', { 'style': 'display:inline-flex;align-items:center;gap:6px;cursor:pointer;font-size:0.88rem;' }, [
					splitCb, E('span', {}, _('Tách riêng tên WiFi 2.4G và 5G'))
				])
			]),
			E('div', { 'class': 'wm-easy-form' }, [
				E('div', { 'class': 'wm-field' }, [
					E('label', {}, _('Bảo mật WiFi')),
					encSelect
				]),
				pwdField,
				E('div', { 'class': 'wm-field' }, [
					E('label', {}, _('Mã ghép Mesh (PIN dùng chung cho các cục)')),
					E('div', { 'class': 'wm-input-group' }, [
						ctrlPinInput,
						E('button', { 'type': 'button', 'class': 'btn cbi-button', 'click': function() { copyText(ctrlPinInput.value, 'Mã PIN'); } }, _('Chép')),
						E('button', { 'type': 'button', 'class': 'btn cbi-button', 'click': function() { ctrlPinInput.value = genPin6(); } }, _('Đổi mã'))
					])
				])
			]),
			E('div', { 'style': 'margin-top:12px;' }, [
				E('label', { 'style': 'display:inline-flex;align-items:center;gap:6px;cursor:pointer;' }, [
					roamCb, E('span', {}, _('Bật chuyển vùng mượt tự động (Roaming 802.11k/v/r + ưu tiên 5G)'))
				])
			]),
			E('div', { 'style': 'margin-top:14px;display:flex;gap:10px;align-items:center;flex-wrap:wrap;' }, [
				E('button', {
					'type': 'button',
					'class': 'btn cbi-button cbi-button-apply',
					'click': function() {
						var splitOn = !!splitCb.checked;
						var enc = encSelect.value;
						var pwd = pwdInput.value || '';
						var pin = (ctrlPinInput.value || '').trim();
						if (!splitOn && !(ssidUnifiedInput.value || '').trim()) {
							ui.addNotification(null, E('p', _('Vui lòng nhập Tên WiFi Mesh.')), 'warning');
							return;
						}
						if (splitOn && (!(ssid2gInput.value || '').trim() || !(ssid5gInput.value || '').trim())) {
							ui.addNotification(null, E('p', _('Vui lòng nhập đủ tên WiFi 2.4G và 5G.')), 'warning');
							return;
						}
						if (enc !== 'none' && pwd.length < 8) {
							ui.addNotification(null, E('p', _('Mật khẩu WiFi cần tối thiểu 8 ký tự.')), 'warning');
							return;
						}
						if (pin.length < 4) {
							ui.addNotification(null, E('p', _('Mã ghép Mesh (PIN) cần tối thiểu 4 ký tự.')), 'warning');
							return;
						}

						ui.showModal(_('Đang áp dụng WiFi Mesh'), [
							E('p', { 'class': 'spinning' }, _('Đang cập nhật WiFi cục bộ và đồng bộ tới các Cục Phụ...'))
						]);
						callQuickController(
							(ssidUnifiedInput.value || '').trim(),
							!splitOn,
							(ssid2gInput.value || '').trim(),
							(ssid5gInput.value || '').trim(),
							enc,
							pwd,
							pin,
							!!roamCb.checked
						).then(function(res) {
							ui.hideModal();
							if (res && res.ok) {
								agentPinInput.value = pin;
								var synced = res.synced_nodes || [];
								var msg = _('Đã lưu & phát WiFi Mesh (v%d)!').format(res.config_version || 1);
								if (synced.length > 0) {
									var okCnt = synced.filter(function(x) { return x.ok; }).length;
									msg += ' ' + _('Đã đồng bộ %d/%d Cục Phụ.').format(okCnt, synced.length);
								}
								ui.addNotification(null, E('p', msg), 'info');
								setTimeout(function() { self.refreshHeader(); }, 2500);
							} else {
								ui.addNotification(null, E('p', _('Lỗi: %s').format((res && res.error) || 'Unknown')), 'error');
							}
						}).catch(function(err) {
							ui.hideModal();
							ui.addNotification(null, E('p', _('Lỗi RPC: %s').format(err.message || err)), 'error');
						});
					}
				}, _('Lưu & Phát WiFi Mesh'))
			])
		]);

		var agentPanel = E('div', { 'style': (selectedRole === 'agent') ? '' : 'display:none;' }, [
			E('div', { 'class': 'wm-easy-form' }, [
				E('div', { 'class': 'wm-field' }, [
					E('label', {}, _('Mã ghép Mesh (PIN từ Router Chính)')),
					agentPinInput
				]),
				E('div', { 'class': 'wm-field' }, [
					E('label', {}, _('IP Router Chính (tùy chọn)')),
					agentCtrlIpInput
				])
			]),
			E('div', { 'style': 'margin-top:10px;' }, [
				E('label', { 'style': 'display:inline-flex;align-items:center;gap:6px;cursor:pointer;' }, [
					bridgeCb, E('span', {}, _('Tự tắt DHCP trên Cục Phụ (khuyên dùng để tránh xung đột IP)'))
				])
			]),
			E('div', { 'class': 'wm-mode-grid' }, [
				E('div', { 'class': 'wm-mode-box' }, [
					E('div', {}, [
						E('div', { 'class': 'wm-role-title' }, _('📶 Cách 1: Ghép Mesh Không dây (WiFi)')),
						E('div', { 'class': 'wm-role-desc' }, _('Dò tìm WiFi từ Router Chính (cả 2.4G & 5G), chọn tên WiFi và nhập mật khẩu để kết nối ngay.'))
					]),
					E('button', {
						'type': 'button',
						'class': 'btn cbi-button cbi-button-apply',
						'click': function() {
							wmScanner.openScanModal({
								band: 'all',
								actionLabel: _('Ghép Mesh'),
								onSelect: function(ap) {
									wmScanner.openConnectModal(ap, {
										meshKey: (agentPinInput.value || '123456').trim(),
										onSuccess: function() {
											setTimeout(function() { self.refreshHeader(); }, 3000);
										}
									});
								}
							});
						}
					}, _('🔍 Dò WiFi Router Chính (2.4G + 5G)'))
				]),
				E('div', { 'class': 'wm-mode-box' }, [
					E('div', {}, [
						E('div', { 'class': 'wm-role-title' }, _('🔌 Cách 2: Ghép Mesh qua dây LAN')),
						E('div', { 'class': 'wm-role-desc' }, _('Cắm dây mạng từ cổng LAN Router Chính vào cổng LAN cục này rồi bấm kích hoạt bên dưới.'))
					]),
					E('button', {
						'type': 'button',
						'class': 'btn cbi-button cbi-button-action',
						'click': function() {
							var pin = (agentPinInput.value || '').trim();
							if (pin.length < 4) {
								ui.addNotification(null, E('p', _('Mã ghép Mesh (PIN) cần tối thiểu 4 ký tự.')), 'warning');
								return;
							}
							ui.showModal(_('Đang chuyển sang Cục Phụ (LAN)'), [
								E('p', { 'class': 'spinning' }, _('Đang kích hoạt chế độ Bridge LAN và tìm Router Chính...'))
							]);
							callQuickAgentWired(pin, (agentCtrlIpInput.value || '').trim(), !!bridgeCb.checked).then(function(res) {
								ui.hideModal();
								if (res && res.ok) {
									ui.addNotification(null, E('p', _('Đã chuyển sang Cục Phụ (dây LAN). Cục này sẽ tự nhận tên WiFi & mật khẩu từ Router Chính sau vài giây!')), 'info');
									setTimeout(function() { self.refreshHeader(); }, 2500);
								} else {
									ui.addNotification(null, E('p', _('Lỗi: %s').format((res && res.error) || 'Unknown')), 'error');
								}
							}).catch(function(err) {
								ui.hideModal();
								ui.addNotification(null, E('p', _('Lỗi RPC: %s').format(err.message || err)), 'error');
							});
						}
					}, _('Kích hoạt Mesh qua dây LAN'))
				])
			])
		]);

		function selectRole(role) {
			selectedRole = role;
			ctrlCard.className = 'wm-role-card' + (role === 'controller' ? ' active' : '');
			agentCard.className = 'wm-role-card' + (role === 'agent' ? ' active' : '');
			ctrlPanel.style.display = (role === 'controller') ? '' : 'none';
			agentPanel.style.display = (role === 'agent') ? '' : 'none';
		}

		ctrlCard.addEventListener('click', function() { selectRole('controller'); });
		agentCard.addEventListener('click', function() { selectRole('agent'); });

		return E('div', { 'class': 'wm-card' }, [
			E('h3', { 'class': 'wm-card-title' }, _('Thiết lập nhanh WiFi Mesh (2 bước)')),
			E('div', { 'class': 'wm-role-grid' }, [ ctrlCard, agentCard ]),
			ctrlPanel,
			agentPanel
		]);
	},

	render: function(data) {
		var self = this;
		ensureCss();

		var isCtrl = (data && data.local && data.local.role === 'controller');

		var root = E('div', { 'id': 'wifimesh-main-root', 'class': 'wm-wrap' }, [
			E('div', { 'class': 'wm-header' }, [
				E('div', { 'class': 'wm-header-left' }, [
					E('h2', { 'class': 'wm-title' }, _('Thiết lập WiFi Mesh')),
					E('div', { 'id': 'wm-header-badges', 'style': 'display:flex;gap:6px;flex-wrap:wrap;' })
				]),
				E('div', { 'class': 'wm-actions' }, [
					E('a', {
						'class': 'btn cbi-button cbi-button-action',
						'href': L.url('admin/network/wifimesh/topology')
					}, _('📊 Xem Sơ đồ Mesh')),
					E('button', {
						'id': 'wm-btn-sync-all',
						'class': 'btn cbi-button cbi-button-apply',
						'style': isCtrl ? '' : 'display:none;',
						'click': function() { self.handleSyncAll(); }
					}, _('Đồng bộ tất cả')),
					E('button', {
						'class': 'btn cbi-button',
						'click': function() { self.refreshHeader(); }
					}, _('Làm mới'))
				])
			]),

			this.buildEasySetupCard(data)
		]);

		requestAnimationFrame(function() {
			self.updateHeader(data);
		});

		poll.add(function() {
			return self.refreshHeader();
		}, 10);

		return root;
	},

	handleSave: null,
	handleSaveApply: null,
	handleReset: null
});
