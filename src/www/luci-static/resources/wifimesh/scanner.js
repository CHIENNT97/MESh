'use strict';
'require baseclass';
'require rpc';
'require ui';
'require dom';

var callStartScan = rpc.declare({
	object: 'luci.wifimesh',
	method: 'startScan',
	params: [ 'band' ],
	expect: {}
});

var callGetScanResult = rpc.declare({
	object: 'luci.wifimesh',
	method: 'getScanResult',
	expect: {}
});

var callConnectWirelessMesh = rpc.declare({
	object: 'luci.wifimesh',
	method: 'connectWirelessMesh',
	params: [ 'ssid', 'bssid', 'band', 'channel', 'encryption', 'key', 'mesh_key', 'set_agent', 'bridge_mode' ],
	expect: {}
});

function renderRssiBars(rssi) {
	var v = parseInt(rssi, 10);
	var cls = 'weak', bars = 1, text = 'N/A';
	if (!isNaN(v) && v >= -115) {
		text = v + ' dBm';
		if (v >= -60) { cls = 'good'; bars = 4; }
		else if (v >= -72) { cls = 'mid'; bars = 3; }
		else if (v >= -82) { cls = 'weak'; bars = 2; }
	}
	var heights = [ 4, 7, 10, 14 ];
	var barEls = [];
	for (var i = 0; i < 4; i++) {
		barEls.push(E('span', {
			'class': 'wm-rssi-bar' + (i < bars ? (' active ' + cls) : ''),
			'style': 'height:' + heights[i] + 'px'
		}));
	}
	return E('span', { 'class': 'wm-rssi-wrap' }, [
		E('span', { 'class': 'wm-rssi-bars' }, barEls),
		E('span', { 'class': 'wm-mono' }, text)
	]);
}

return baseclass.extend({
	openScanModal: function(opts) {
		var options = opts || {};
		var activeBand = options.band || 'all';
		var searchQuery = '';
		var meshOnly = false;
		var latestRes = { scanning: true, results: [] };
		var pollTimer = null;
		var closed = false;

		function stopPolling() {
			closed = true;
			if (pollTimer) {
				clearTimeout(pollTimer);
				pollTimer = null;
			}
		}

		function closeModal() {
			stopPolling();
			ui.hideModal();
		}

		var statusEl = E('div', { 'class': 'wm-scan-status' });
		var tableWrap = E('div', { 'class': 'wm-scan-table-wrap' });

		function renderTable() {
			var list = latestRes.results || [];
			var q = searchQuery.trim().toLowerCase();

			var filtered = list.filter(function(ap) {
				if (meshOnly && !ap.is_mesh)
					return false;
				if (q) {
					var hay = ((ap.ssid || '') + ' ' + (ap.bssid || '')).toLowerCase();
					if (hay.indexOf(q) < 0)
						return false;
				}
				return true;
			});

			if (latestRes.scanning) {
				DOM.content(statusEl, [
					E('span', { 'class': 'spinning' },
						_('Đang dò WiFi (%s)... Đã tìm thấy %d điểm phát').format(
							activeBand === 'all' ? '2.4 GHz + 5 GHz' : activeBand.toUpperCase(),
							list.length))
				]);
			} else {
				var meshCnt = list.filter(function(x) { return x.is_mesh; }).length;
				DOM.content(statusEl, [
					E('span', { 'class': 'wm-badge wm-badge-ok' },
						_('Hoàn tất: %d WiFi (%d gợi ý Mesh)').format(list.length, meshCnt))
				]);
			}

			var rows = [
				E('tr', { 'class': 'tr table-titles' }, [
					E('th', { 'class': 'th' }, _('SSID')),
					E('th', { 'class': 'th' }, _('BSSID')),
					E('th', { 'class': 'th' }, _('Băng tần / Kênh')),
					E('th', { 'class': 'th' }, _('Tín hiệu')),
					E('th', { 'class': 'th' }, _('Bảo mật')),
					E('th', { 'class': 'th right' }, _('Thao tác'))
				])
			];

			if (filtered.length === 0) {
				rows.push(E('tr', { 'class': 'tr' }, [
					E('td', { 'class': 'td center', 'colspan': 6, 'style': 'padding:16px;opacity:0.75;' },
						latestRes.scanning ? _('Đang thu thập kết quả quét WiFi...') : _('Không có mạng WiFi nào khớp bộ lọc.'))
				]));
			} else {
				filtered.forEach(function(ap) {
					var bCls = ap.band === '5g' ? 'wm-badge-5g' : 'wm-badge-2g';
					rows.push(E('tr', { 'class': 'tr' }, [
						E('td', { 'class': 'td' }, [
							E('div', { 'style': 'display:flex;align-items:center;gap:6px;flex-wrap:wrap;' }, [
								E('strong', {}, ap.ssid || _('(Ẩn SSID)')),
								ap.is_mesh ? E('span', { 'class': 'wm-badge wm-badge-mesh' }, 'MESH') : ''
							])
						]),
						E('td', { 'class': 'td wm-mono' }, ap.bssid || ''),
						E('td', { 'class': 'td' }, [
							E('span', { 'class': 'wm-badge ' + bCls, 'style': 'margin-right:6px;' }, (ap.band || '').toUpperCase()),
							E('span', { 'class': 'wm-mono' }, ap.channel > 0 ? ('CH ' + ap.channel) : 'Auto')
						]),
						E('td', { 'class': 'td' }, renderRssiBars(ap.signal)),
						E('td', { 'class': 'td' }, E('span', { 'class': 'wm-mono' }, ap.encryption || 'psk2')),
						E('td', { 'class': 'td right' }, [
							E('button', {
								'class': 'btn cbi-button cbi-button-apply',
								'click': function() {
									closeModal();
									if (options.onSelect)
										options.onSelect(ap);
								}
							}, options.actionLabel || _('Chọn'))
						])
					]));
				});
			}

			DOM.content(tableWrap, E('table', { 'class': 'table' }, rows));
		}

		function pollLoop() {
			if (closed)
				return;
			L.resolveDefault(callGetScanResult(), { scanning: false, results: [] }).then(function(res) {
				if (closed)
					return;
				latestRes = res || { scanning: false, results: [] };
				renderTable();
				if (latestRes.scanning) {
					pollTimer = setTimeout(pollLoop, 1200);
				}
			});
		}

		function triggerScan(band) {
			activeBand = band;
			if (pollTimer) {
				clearTimeout(pollTimer);
				pollTimer = null;
			}
			latestRes = { scanning: true, results: [] };
			renderTable();
			callStartScan(band).then(function() {
				if (!closed)
					pollTimer = setTimeout(pollLoop, 900);
			}).catch(function(err) {
				latestRes = { scanning: false, results: [] };
				renderTable();
				ui.addNotification(null, E('p', _('Không thể khởi chạy quét WiFi: %s').format(err.message || err)), 'error');
			});
		}

		var searchInput = E('input', {
			'type': 'text',
			'class': 'cbi-input-text',
			'placeholder': _('Lọc tên WiFi hoặc BSSID...'),
			'input': function(ev) {
				searchQuery = ev.target.value || '';
				renderTable();
			}
		});

		var meshOnlyCb = E('input', {
			'type': 'checkbox',
			'change': function(ev) {
				meshOnly = !!ev.target.checked;
				renderTable();
			}
		});

		var modalContent = [
			E('div', { 'class': 'wm-scan-toolbar' }, [
				E('div', { 'style': 'display:flex;gap:6px;flex-wrap:wrap;' }, [
					E('button', { 'class': 'btn cbi-button cbi-button-action', 'click': function() { triggerScan('all'); } }, _('Dò cả 2.4G + 5G')),
					E('button', { 'class': 'btn cbi-button', 'click': function() { triggerScan('5g'); } }, _('Chỉ 5 GHz')),
					E('button', { 'class': 'btn cbi-button', 'click': function() { triggerScan('2g'); } }, _('Chỉ 2.4 GHz'))
				]),
				E('div', { 'style': 'display:flex;gap:10px;align-items:center;flex-wrap:wrap;' }, [
					searchInput,
					E('label', { 'style': 'display:inline-flex;align-items:center;gap:5px;cursor:pointer;' }, [
						meshOnlyCb,
						E('span', {}, _('Chỉ hiện WiFi Mesh'))
					])
				])
			]),
			statusEl,
			tableWrap,
			E('div', { 'class': 'right', 'style': 'margin-top:12px;' }, [
				E('button', { 'class': 'btn', 'click': closeModal }, _('Đóng'))
			])
		];

		ui.showModal(_('Dò tìm WiFi Mesh không dây'), modalContent);
		triggerScan(activeBand);
	},

	openConnectModal: function(ap, optsOrCb) {
		var opts = (typeof optsOrCb === 'function') ? { onSuccess: optsOrCb } : (optsOrCb || {});
		var needKey = (ap.encryption && ap.encryption !== 'none');
		var keyInput = E('input', {
			'type': 'password',
			'class': 'cbi-input-password',
			'placeholder': _('Nhập mật khẩu WiFi (tối thiểu 8 ký tự)...'),
			'style': 'width:100%;'
		});
		var pinInput = E('input', {
			'type': 'text',
			'class': 'cbi-input-text',
			'value': opts.meshKey || '123456',
			'placeholder': '123456',
			'style': 'width:100%;'
		});
		var agentCb = E('input', { 'type': 'checkbox', 'checked': true });
		var bridgeCb = E('input', { 'type': 'checkbox', 'checked': true });
		var errBox = E('div', { 'style': 'color:#ef4444;margin-top:8px;display:none;' });

		ui.showModal(_('Kết nối WiFi Mesh không dây'), [
			E('div', { 'class': 'wm-kv-grid', 'style': 'margin-bottom:12px;' }, [
				E('div', { 'class': 'wm-kv-item' }, [ E('span', {}, 'SSID'), E('strong', {}, ap.ssid || '(Ẩn)') ]),
				E('div', { 'class': 'wm-kv-item' }, [ E('span', {}, 'BSSID'), E('span', { 'class': 'wm-mono' }, ap.bssid || '') ]),
				E('div', { 'class': 'wm-kv-item' }, [ E('span', {}, _('Băng tần / Kênh')), E('strong', {}, (ap.band || '').toUpperCase() + ' • CH ' + (ap.channel || 'Auto')) ]),
				E('div', { 'class': 'wm-kv-item' }, [ E('span', {}, _('Bảo mật')), E('span', { 'class': 'wm-mono' }, ap.encryption || 'psk2') ])
			]),
			needKey ? E('div', { 'style': 'margin-bottom:10px;' }, [
				E('label', { 'style': 'display:block;font-weight:600;margin-bottom:4px;' }, _('Mật khẩu WiFi Uplink')),
				keyInput
			]) : E('p', { 'style': 'opacity:0.78;' }, _('Mạng WiFi này không có mật khẩu (Open).')),
			E('div', { 'style': 'margin-bottom:12px;' }, [
				E('label', { 'style': 'display:block;font-weight:600;margin-bottom:4px;' }, _('Mã ghép Mesh (PIN giống với Router Chính)')),
				pinInput
			]),
			E('div', { 'style': 'display:flex;flex-direction:column;gap:6px;margin-bottom:10px;' }, [
				E('label', { 'style': 'display:flex;align-items:center;gap:8px;cursor:pointer;' }, [
					agentCb,
					E('span', {}, _('Chuyển modem này sang vai trò Cục Phụ (Agent)'))
				]),
				E('label', { 'style': 'display:flex;align-items:center;gap:8px;cursor:pointer;' }, [
					bridgeCb,
					E('span', {}, _('Tự tắt DHCP trên Cục Phụ để tránh trùng IP (Bridge Mode)'))
				])
			]),
			errBox,
			E('div', { 'class': 'right', 'style': 'margin-top:14px;display:flex;justify-content:flex-end;gap:8px;' }, [
				E('button', { 'class': 'btn', 'click': ui.hideModal }, _('Hủy')),
				E('button', {
					'class': 'btn cbi-button cbi-button-apply',
					'click': function() {
						var pwd = keyInput.value || '';
						var pin = (pinInput.value || '').trim();
						if (needKey && pwd.length < 8) {
							errBox.style.display = 'block';
							errBox.textContent = _('Vui lòng nhập mật khẩu WiFi tối thiểu 8 ký tự.');
							return;
						}
						if (pin.length < 4) {
							errBox.style.display = 'block';
							errBox.textContent = _('Mã ghép Mesh (PIN) cần tối thiểu 4 ký tự.');
							return;
						}
						errBox.style.display = 'none';
						ui.showModal(_('Đang kết nối WiFi Mesh...'), [
							E('p', { 'class': 'spinning' }, _('Đang cấu hình Backhaul không dây tới "%s" (%s) và tải lại WiFi...').format(ap.ssid || ap.bssid, (ap.band || '').toUpperCase()))
						]);
						callConnectWirelessMesh(
							ap.ssid || '',
							ap.bssid || '',
							ap.band || '5g',
							ap.channel ? String(ap.channel) : '',
							ap.encryption || 'psk2',
							pwd,
							pin,
							!!agentCb.checked,
							!!bridgeCb.checked
						).then(function(res) {
							ui.hideModal();
							if (res && res.ok) {
								ui.addNotification(null, E('p', _('Đã kết nối Mesh không dây tới "%s" (%s). WiFi đang khởi động lại và sẽ tự ghép sau vài giây.').format(ap.ssid, (ap.band || '').toUpperCase())), 'info');
								if (opts.onSuccess)
									opts.onSuccess(res);
							} else {
								ui.addNotification(null, E('p', _('Kết nối thất bại: %s').format((res && res.error) || 'Unknown')), 'error');
							}
						}).catch(function(err) {
							ui.hideModal();
							ui.addNotification(null, E('p', _('Lỗi RPC: %s').format(err.message || err)), 'error');
						});
					}
				}, _('Kết nối Mesh ngay'))
			])
		]);
	}
});
