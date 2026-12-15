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

var callSyncAllNodes = rpc.declare({
	object: 'luci.wifimesh',
	method: 'syncAllNodes',
	expect: {}
});

var callNodeAction = rpc.declare({
	object: 'luci.wifimesh',
	method: 'nodeAction',
	params: [ 'ip', 'action' ],
	expect: {}
});

var callKickClient = rpc.declare({
	object: 'luci.wifimesh',
	method: 'kickClient',
	params: [ 'ip', 'local', 'ifname', 'mac' ],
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

function fmtUptime(sec) {
	var s = parseInt(sec, 10) || 0;
	var d = Math.floor(s / 86400);
	var h = Math.floor((s % 86400) / 3600);
	var m = Math.floor((s % 3600) / 60);
	if (d > 0) return d + 'd ' + h + 'h ' + m + 'm';
	if (h > 0) return h + 'h ' + m + 'm';
	return m + 'm ' + (s % 60) + 's';
}

function renderRssiWidget(rssi) {
	var v = parseInt(rssi, 10);
	var cls = 'weak', bars = 1, text = 'N/A';
	if (!isNaN(v) && v >= -115) {
		text = v + ' dBm';
		if (v >= -60) { cls = 'good'; bars = 4; }
		else if (v >= -72) { cls = 'mid'; bars = 3; }
		else if (v >= -82) { cls = 'weak'; bars = 2; }
	}
	var heights = [ 4, 7, 10, 14 ];
	var els = [];
	for (var i = 0; i < 4; i++) {
		els.push(E('span', {
			'class': 'wm-rssi-bar' + (i < bars ? (' active ' + cls) : ''),
			'style': 'height:' + heights[i] + 'px'
		}));
	}
	return E('span', { 'class': 'wm-rssi-wrap' }, [
		E('span', { 'class': 'wm-rssi-bars' }, els),
		E('span', { 'class': 'wm-mono' }, text)
	]);
}

function svgEl(tag, attrs, text) {
	var el = document.createElementNS('http://www.w3.org/2000/svg', tag);
	if (attrs) {
		Object.keys(attrs).forEach(function(k) {
			el.setAttribute(k, attrs[k]);
		});
	}
	if (text != null)
		el.textContent = text;
	return el;
}

function buildTopologySvg(local, peers) {
	var ctrlNode = null;
	var agents = [];
	var seenIds = {};
	var all = [];

	var pushUnique = function(node, isLocal) {
		if (!node) return;
		var nid = node.node_id || (isLocal ? 'local' : (node.ip || ''));
		if (nid && seenIds[nid]) return;
		if (nid) seenIds[nid] = true;
		all.push(Object.assign({ is_local: isLocal, online: isLocal ? true : (node.online !== false) }, node));
	};

	pushUnique(local, true);
	(peers || []).forEach(function(p) {
		pushUnique(p, false);
	});

	all.forEach(function(n) {
		if (n.role === 'controller' && !ctrlNode)
			ctrlNode = n;
		else
			agents.push(n);
	});

	var count = Math.max(1, agents.length);
	var width = Math.max(660, count * 215 + 80);
	var height = agents.length > 0 ? 295 : 185;
	var cx = width / 2;

	var svg = svgEl('svg', {
		'class': 'wm-topo-svg',
		'viewBox': '0 0 ' + width + ' ' + height,
		'width': width,
		'height': height
	});

	svg.appendChild(svgEl('rect', {
		x: cx - 72, y: 10, width: 144, height: 34, rx: 17,
		fill: 'rgba(59,130,246,0.16)', stroke: '#3b82f6', 'stroke-width': 1.5
	}));
	svg.appendChild(svgEl('text', {
		x: cx, y: 31, 'text-anchor': 'middle', fill: 'currentColor',
		'font-size': '12', 'font-weight': '700'
	}, '🌐 Internet / 5G'));

	svg.appendChild(svgEl('line', {
		x1: cx, y1: 44, x2: cx, y2: 72,
		stroke: '#3b82f6', 'stroke-width': 2
	}));

	var ctrlW = 224, ctrlH = 70, ctrlX = cx - ctrlW / 2, ctrlY = 72;
	if (ctrlNode) {
		svg.appendChild(svgEl('rect', {
			x: ctrlX, y: ctrlY, width: ctrlW, height: ctrlH, rx: 10,
			fill: 'rgba(16,185,129,0.14)', stroke: '#10b981', 'stroke-width': 2
		}));
		svg.appendChild(svgEl('text', {
			x: cx, y: ctrlY + 23, 'text-anchor': 'middle', fill: 'currentColor',
			'font-size': '13', 'font-weight': '700'
		}, (ctrlNode.hostname || 'Router Chính') + (ctrlNode.is_local ? ' (Cục này)' : '')));
		svg.appendChild(svgEl('text', {
			x: cx, y: ctrlY + 41, 'text-anchor': 'middle', fill: 'currentColor',
			'font-size': '11', opacity: '0.85'
		}, 'Router Chính • ' + (ctrlNode.ip || 'N/A')));
		svg.appendChild(svgEl('text', {
			x: cx, y: ctrlY + 58, 'text-anchor': 'middle', fill: '#10b981',
			'font-size': '11', 'font-weight': '600'
		}, ((ctrlNode.clients || []).length) + ' thiết bị • ' + (ctrlNode.driver || 'mtwifi')));
	} else {
		var localBh = (local && local.backhaul) || {};
		var upTitle = (localBh.type === 'wireless' && localBh.ssid)
			? ('Uplink: ' + localBh.ssid)
			: _('Router Chính (Uplink)');
		var upSub = (localBh.type === 'wireless' && localBh.ssid)
			? _('WiFi Uplink • Chưa cài Mesh')
			: _('Chưa phát hiện Router Chính Mesh');
		svg.appendChild(svgEl('rect', {
			x: ctrlX, y: ctrlY, width: ctrlW, height: ctrlH, rx: 10,
			fill: 'rgba(148,163,184,0.10)', stroke: '#94a3b8', 'stroke-width': 1.6,
			'stroke-dasharray': '5,4'
		}));
		svg.appendChild(svgEl('text', {
			x: cx, y: ctrlY + 27, 'text-anchor': 'middle', fill: 'currentColor',
			'font-size': '12.5', 'font-weight': '700'
		}, upTitle));
		svg.appendChild(svgEl('text', {
			x: cx, y: ctrlY + 48, 'text-anchor': 'middle', fill: 'currentColor',
			'font-size': '11', opacity: '0.75'
		}, upSub));
	}

	if (agents.length === 0) {
		svg.appendChild(svgEl('text', {
			x: cx, y: ctrlY + 95, 'text-anchor': 'middle', fill: 'currentColor',
			'font-size': '12', opacity: '0.68'
		}, 'Chưa phát hiện Cục Phụ nào. Cắm dây LAN hoặc dùng "Dò WiFi Mesh" trên Cục Phụ để ghép nối.'));
		return svg;
	}

	var spacing = width / (agents.length + 1);
	agents.forEach(function(ag, idx) {
		var ax = spacing * (idx + 1);
		var ay = 198;
		var agW = 194, agH = 74;
		var bh = ag.backhaul || {};
		var online = ag.online !== false;
		var isWifiBh = bh.type === 'wireless';
		var lineColor = !online ? '#9ca3af' : (isWifiBh ? (bh.signal >= -70 ? '#3b82f6' : '#f59e0b') : '#10b981');

		var lineAttrs = {
			x1: cx, y1: ctrlY + ctrlH, x2: ax, y2: ay,
			stroke: lineColor, 'stroke-width': 2.2
		};
		if (isWifiBh || !online)
			lineAttrs['stroke-dasharray'] = '6,4';
		svg.appendChild(svgEl('line', lineAttrs));

		var bhLabel = !online ? 'Offline' :
			(isWifiBh ? ('WiFi ' + (bh.band || '').toUpperCase() + ' ' + (bh.signal || '') + 'dBm') :
			(bh.type === 'ethernet' ? ('LAN ' + (bh.link_speed || 1000) + 'M') : 'LAN'));

		var midX = (cx + ax) / 2;
		var midY = (ctrlY + ctrlH + ay) / 2 - 4;
		svg.appendChild(svgEl('rect', {
			x: midX - 46, y: midY - 11, width: 92, height: 18, rx: 9,
			fill: 'rgba(15,23,42,0.84)', stroke: lineColor, 'stroke-width': 1
		}));
		svg.appendChild(svgEl('text', {
			x: midX, y: midY + 2, 'text-anchor': 'middle', fill: '#f8fafc',
			'font-size': '10', 'font-weight': '600'
		}, bhLabel));

		svg.appendChild(svgEl('rect', {
			x: ax - agW / 2, y: ay, width: agW, height: agH, rx: 10,
			fill: online ? 'rgba(59,130,246,0.12)' : 'rgba(239,68,68,0.08)',
			stroke: online ? '#3b82f6' : '#ef4444', 'stroke-width': 1.8
		}));
		svg.appendChild(svgEl('text', {
			x: ax, y: ay + 22, 'text-anchor': 'middle', fill: 'currentColor',
			'font-size': '12.5', 'font-weight': '700'
		}, (ag.hostname || 'Cục Phụ') + (ag.is_local ? ' (Cục này)' : '')));
		svg.appendChild(svgEl('text', {
			x: ax, y: ay + 40, 'text-anchor': 'middle', fill: 'currentColor',
			'font-size': '11', opacity: '0.85'
		}, (ag.ip || 'N/A') + ' • ' + (ag.driver || '')));
		svg.appendChild(svgEl('text', {
			x: ax, y: ay + 58, 'text-anchor': 'middle', fill: online ? '#3b82f6' : '#ef4444',
			'font-size': '11', 'font-weight': '600'
		}, online ? (((ag.clients || []).length) + ' thiết bị • v' + (ag.config_version || 1)) : 'Mất kết nối'));
	});

	return svg;
}

return view.extend({
	filterState: {
		search: '',
		nodeId: 'all',
		band: 'all'
	},
	lastData: null,

	load: function() {
		return L.resolveDefault(callGetStatus(), {});
	},

	handleNodeAction: function(ip, action, hostname) {
		var self = this;
		if (action === 'reboot' && !confirm(_('Khởi động lại "%s" (%s)?').format(hostname || ip, ip)))
			return;
		ui.showModal(_('Đang gửi lệnh...'), [
			E('p', { 'class': 'spinning' }, _('Đang thực thi "%s" tới %s...').format(action, ip))
		]);
		callNodeAction(ip, action).then(function(res) {
			ui.hideModal();
			if (res && res.ok) {
				ui.addNotification(null, E('p', _('Thao tác "%s" tới %s thành công!').format(action, ip)), 'info');
				self.refreshNow();
			} else {
				ui.addNotification(null, E('p', _('Thao tác thất bại: %s').format((res && res.error) || 'Unknown')), 'error');
			}
		}).catch(function(err) {
			ui.hideModal();
			ui.addNotification(null, E('p', _('Lỗi RPC: %s').format(err.message || err)), 'error');
		});
	},

	handleKickClient: function(client) {
		var self = this;
		var label = client.hostname || client.ip || client.mac;
		callKickClient(client.node_ip || '', !!client.is_local, client.ifname, client.mac).then(function(res) {
			if (res && res.ok) {
				ui.addNotification(null, E('p', _('Đã yêu cầu chuyển vùng cho %s.').format(label)), 'info');
				setTimeout(function() { self.refreshNow(); }, 1200);
			} else {
				ui.addNotification(null, E('p', _('Không thể chuyển vùng %s: %s').format(label, (res && res.error) || 'Lỗi')), 'warning');
			}
		});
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
				self.refreshNow();
			} else {
				ui.addNotification(null, E('p', _('Đồng bộ thất bại: %s').format((res && res.error) || 'Lỗi')), 'error');
			}
		});
	},

	refreshNow: function() {
		var self = this;
		return L.resolveDefault(callGetStatus(), {}).then(function(data) {
			self.updateDashboard(data);
		});
	},

	renderNodeCard: function(node, isLocal) {
		var self = this;
		var online = isLocal || (node.online !== false);
		var isCtrl = node.role === 'controller';
		var bh = node.backhaul || {};
		var bhText = isCtrl ? 'Router Chính (Internet)' :
			(bh.type === 'wireless' ? ('WiFi ' + (bh.band || '').toUpperCase() + ' (' + (bh.signal || '') + ' dBm)') :
			(bh.type === 'ethernet' ? ('Dây LAN (' + (bh.link_speed || 1000) + ' Mbps)') : 'Mạng LAN'));

		var radiosEl = (node.radios || []).map(function(r) {
			var bCls = r.band === '5g' ? 'wm-badge-5g' : 'wm-badge-2g';
			return E('div', { 'style': 'display:flex;justify-content:space-between;align-items:center;gap:6px;' }, [
				E('span', {}, [
					E('span', { 'class': 'wm-badge ' + bCls, 'style': 'margin-right:6px;' }, (r.band || '').toUpperCase()),
					E('strong', {}, r.ssid || '(ẩn)')
				]),
				E('span', { 'class': 'wm-mono', 'style': 'opacity:0.8;' }, 'CH ' + (r.channel || '?') + ' • ' + (r.clients_count || 0) + ' máy')
			]);
		});

		var btns = [];
		if (node.ip) {
			btns.push(E('button', {
				'class': 'btn cbi-button cbi-button-action',
				'click': function() { self.handleNodeAction(node.peer_ip || node.ip, 'ping', node.hostname); }
			}, _('Ping')));

			if (!isLocal && !isCtrl) {
				btns.push(E('button', {
					'class': 'btn cbi-button cbi-button-apply',
					'click': function() { self.handleNodeAction(node.peer_ip || node.ip, 'sync', node.hostname); }
				}, _('Đồng bộ')));
			}

			if (!isLocal) {
				btns.push(E('a', {
					'class': 'btn cbi-button',
					'href': 'http://' + (node.peer_ip || node.ip),
					'target': '_blank',
					'rel': 'noreferrer'
				}, _('Mở trang quản trị')));
				btns.push(E('button', {
					'class': 'btn cbi-button cbi-button-negative',
					'click': function() { self.handleNodeAction(node.peer_ip || node.ip, 'reboot', node.hostname); }
				}, _('Khởi động lại')));
			}
		}

		return E('div', { 'class': 'wm-node-card' + (online ? '' : ' is-offline') }, [
			E('div', { 'class': 'wm-node-head' }, [
				E('div', {}, [
					E('div', { 'class': 'wm-node-name' }, [
						node.hostname || 'OpenWrt',
						isLocal ? E('span', { 'class': 'wm-badge wm-badge-info', 'style': 'margin-left:6px;' }, _('Cục này')) : ''
					]),
					E('div', { 'class': 'wm-node-meta wm-mono' }, (node.ip || 'N/A') + ' • ' + (node.driver || ''))
				]),
				E('div', { 'style': 'display:flex;gap:4px;flex-wrap:wrap;' }, [
					E('span', { 'class': 'wm-badge ' + (isCtrl ? 'wm-badge-ok' : 'wm-badge-info') }, isCtrl ? _('Router Chính') : _('Cục Phụ')),
					E('span', { 'class': 'wm-badge ' + (online ? 'wm-badge-ok' : 'wm-badge-err') }, online ? _('Online') : _('Offline'))
				])
			]),
			E('div', { 'class': 'wm-node-meta' }, [
				E('strong', {}, _('Kết nối: ')), bhText,
				' • ', E('strong', {}, 'Uptime: '), fmtUptime(node.uptime)
			]),
			E('div', { 'class': 'wm-node-radios' }, radiosEl.length ? radiosEl : [ E('div', { 'style': 'opacity:0.65;' }, _('Đang cập nhật thông tin WiFi...')) ]),
			E('div', { 'class': 'wm-node-btns' }, btns)
		]);
	},

	renderClientsTable: function(clients) {
		var self = this;
		var s = (this.filterState.search || '').toLowerCase();
		var nFilter = this.filterState.nodeId;
		var bFilter = this.filterState.band;

		var filtered = (clients || []).filter(function(c) {
			if (nFilter !== 'all' && c.node_id !== nFilter) return false;
			if (bFilter !== 'all' && c.band !== bFilter) return false;
			if (s) {
				var hay = ((c.hostname || '') + ' ' + (c.ip || '') + ' ' + (c.mac || '') + ' ' + (c.node_hostname || '')).toLowerCase();
				if (hay.indexOf(s) < 0) return false;
			}
			return true;
		});

		var rows = [
			E('tr', { 'class': 'tr table-titles' }, [
				E('th', { 'class': 'th' }, _('Thiết bị')),
				E('th', { 'class': 'th' }, _('IP / MAC')),
				E('th', { 'class': 'th' }, _('Đang nối vào')),
				E('th', { 'class': 'th' }, _('Băng tần')),
				E('th', { 'class': 'th' }, _('Tín hiệu')),
				E('th', { 'class': 'th' }, _('Tốc độ')),
				E('th', { 'class': 'th right' }, _('Thao tác'))
			])
		];

		if (filtered.length === 0) {
			rows.push(E('tr', { 'class': 'tr' }, [
				E('td', { 'class': 'td center', 'colspan': 7, 'style': 'padding:16px;opacity:0.7;' }, _('Chưa có thiết bị WiFi nào đang kết nối.'))
			]));
		} else {
			filtered.forEach(function(c) {
				var bCls = c.band === '5g' ? 'wm-badge-5g' : 'wm-badge-2g';
				rows.push(E('tr', { 'class': 'tr' }, [
					E('td', { 'class': 'td' }, E('strong', {}, c.hostname || _('(Thiết bị ẩn danh)'))),
					E('td', { 'class': 'td wm-mono' }, [
						E('div', {}, c.ip || 'N/A'),
						E('div', { 'style': 'opacity:0.72;font-size:0.8em;' }, c.mac || '')
					]),
					E('td', { 'class': 'td' }, c.node_hostname || c.node_ip || ''),
					E('td', { 'class': 'td' }, [
						E('span', { 'class': 'wm-badge ' + bCls }, (c.band || '').toUpperCase()),
						' ', E('span', { 'style': 'font-size:0.85em;' }, c.ssid || '')
					]),
					E('td', { 'class': 'td' }, renderRssiWidget(c.signal)),
					E('td', { 'class': 'td wm-mono' }, (c.tx_rate_mbps || 0) + ' / ' + (c.rx_rate_mbps || 0) + ' Mbps'),
					E('td', { 'class': 'td right' }, [
						E('button', {
							'class': 'btn cbi-button cbi-button-action',
							'click': function() { self.handleKickClient(c); }
						}, _('Chuyển vùng'))
					])
				]));
			});
		}
		return E('table', { 'class': 'table' }, rows);
	},

	updateDashboard: function(data) {
		this.lastData = data;
		if (!data || !data.local)
			return;

		var local = data.local;
		var peers = data.peers || [];
		var clients = data.all_clients || [];
		var summary = data.summary || {};
		var cfg = data.config || {};
		var kvr = summary.roaming_kvr || {};
		var allNodes = [ Object.assign({ is_local: true, online: true }, local) ].concat(peers);

		var kvrTags = [];
		if (kvr.k) kvrTags.push('11k');
		if (kvr.v) kvrTags.push('11v');
		if (kvr.r) kvrTags.push('11r');

		var statusEl = document.getElementById('wm-topo-badges');
		if (statusEl) {
			DOM.content(statusEl, [
				E('span', { 'class': 'wm-badge ' + (data.running ? 'wm-badge-ok' : 'wm-badge-err') },
					data.running ? _('● Mesh đang chạy') : _('○ Mesh đã tắt')),
				E('span', { 'class': 'wm-badge ' + (local.role === 'controller' ? 'wm-badge-ok' : 'wm-badge-info') },
					local.role === 'controller' ? _('Router Chính') : _('Cục Phụ')),
				E('span', { 'class': 'wm-badge wm-badge-info' }, 'Driver: ' + (local.driver || 'mtwifi'))
			]);
		}

		var syncBtn = document.getElementById('wm-topo-sync-all');
		if (syncBtn)
			syncBtn.style.display = (local.role === 'controller') ? '' : 'none';

		var kpiBox = document.getElementById('wm-kpi-container');
		if (kpiBox) {
			DOM.content(kpiBox, [
				E('div', { 'class': 'wm-kpi-card' }, [
					E('div', { 'class': 'wm-kpi-label' }, _('Số cục Mesh')),
					E('div', { 'class': 'wm-kpi-value' }, (summary.online_nodes || 1) + ' / ' + (summary.total_nodes || 1)),
					E('div', { 'class': 'wm-kpi-sub' }, 'PIN: ' + (cfg.main?.mesh_key || '123456') + ' • v' + (local.config_version || 1))
				]),
				E('div', { 'class': 'wm-kpi-card' }, [
					E('div', { 'class': 'wm-kpi-label' }, _('Thiết bị đang kết nối')),
					E('div', { 'class': 'wm-kpi-value' }, String(summary.total_clients || 0)),
					E('div', { 'class': 'wm-kpi-sub' }, _('Tổng máy toàn mạng Mesh'))
				]),
				E('div', { 'class': 'wm-kpi-card' }, [
					E('div', { 'class': 'wm-kpi-label' }, _('Backhaul cục này')),
					E('div', { 'class': 'wm-kpi-value' }, local.role === 'controller' ? _('Gateway') :
						(local.backhaul?.type === 'wireless' ? _('WiFi Link') : _('Dây LAN'))),
					E('div', { 'class': 'wm-kpi-sub' }, local.backhaul?.type === 'wireless' ?
						((local.backhaul.band || '').toUpperCase() + ' • ' + (local.backhaul.signal || '') + ' dBm') :
						((local.backhaul?.iface || 'br-lan') + ' • ' + (local.backhaul?.link_speed || 1000) + ' Mbps'))
				]),
				E('div', { 'class': 'wm-kpi-card' }, [
					E('div', { 'class': 'wm-kpi-label' }, _('Roaming liền mạch')),
					E('div', { 'class': 'wm-kpi-value' }, kvrTags.length ? kvrTags.join(' / ') : _('Tắt')),
					E('div', { 'class': 'wm-kpi-sub' }, (kvr.band_steering ? 'Ưu tiên 5G: Bật' : 'Ưu tiên 5G: Tắt'))
				])
			]);
		}

		var nodeSelect = document.getElementById('wm-filter-node');
		if (nodeSelect) {
			var curVal = this.filterState.nodeId;
			DOM.content(nodeSelect, [ E('option', { 'value': 'all' }, _('Tất cả các cục')) ].concat(
				allNodes.map(function(n) {
					return E('option', { 'value': n.node_id }, (n.hostname || n.ip) + (n.is_local ? ' (Cục này)' : ''));
				})
			));
			nodeSelect.value = curVal;
		}

		var topoBox = document.getElementById('wm-topo-container');
		if (topoBox) {
			topoBox.innerHTML = '';
			topoBox.appendChild(buildTopologySvg(local, peers));
		}

		var nodesBox = document.getElementById('wm-nodes-container');
		if (nodesBox) {
			var self = this;
			DOM.content(nodesBox, allNodes.map(function(n) {
				return self.renderNodeCard(n, !!n.is_local);
			}));
		}

		var clientsBox = document.getElementById('wm-clients-table-wrap');
		if (clientsBox)
			DOM.content(clientsBox, this.renderClientsTable(clients));
	},

	render: function(data) {
		var self = this;
		ensureCss();

		var isCtrl = (data && data.local && data.local.role === 'controller');
		var curPin = (data && data.config && data.config.main && data.config.main.mesh_key) || '123456';

		var searchInput = E('input', {
			'type': 'text',
			'class': 'cbi-input-text',
			'placeholder': _('Tìm tên máy, IP, MAC...'),
			'input': function(ev) {
				self.filterState.search = ev.target.value || '';
				if (self.lastData)
					DOM.content(document.getElementById('wm-clients-table-wrap'), self.renderClientsTable(self.lastData.all_clients));
			}
		});

		var nodeFilter = E('select', {
			'id': 'wm-filter-node',
			'class': 'cbi-input-select',
			'change': function(ev) {
				self.filterState.nodeId = ev.target.value || 'all';
				if (self.lastData)
					DOM.content(document.getElementById('wm-clients-table-wrap'), self.renderClientsTable(self.lastData.all_clients));
			}
		}, [ E('option', { 'value': 'all' }, _('Tất cả các cục')) ]);

		var bandFilter = E('select', {
			'class': 'cbi-input-select',
			'change': function(ev) {
				self.filterState.band = ev.target.value || 'all';
				if (self.lastData)
					DOM.content(document.getElementById('wm-clients-table-wrap'), self.renderClientsTable(self.lastData.all_clients));
			}
		}, [
			E('option', { 'value': 'all' }, _('Mọi băng tần')),
			E('option', { 'value': '5g' }, '5 GHz'),
			E('option', { 'value': '2g' }, '2.4 GHz')
		]);

		var root = E('div', { 'id': 'wifimesh-topo-root', 'class': 'wm-wrap' }, [
			E('div', { 'class': 'wm-header' }, [
				E('div', { 'class': 'wm-header-left' }, [
					E('h2', { 'class': 'wm-title' }, _('Sơ đồ mạng WiFi Mesh')),
					E('div', { 'id': 'wm-topo-badges', 'style': 'display:flex;gap:6px;flex-wrap:wrap;' })
				]),
				E('div', { 'class': 'wm-actions' }, [
					E('button', {
						'class': 'btn cbi-button cbi-button-action',
						'click': function() {
							wmScanner.openScanModal({
								band: 'all',
								actionLabel: _('Ghép Mesh'),
								onSelect: function(ap) {
									wmScanner.openConnectModal(ap, {
										meshKey: curPin,
										onSuccess: function() {
											setTimeout(function() { self.refreshNow(); }, 3000);
										}
									});
								}
							});
						}
					}, _('🔍 Dò WiFi Mesh')),
					E('button', {
						'id': 'wm-topo-sync-all',
						'class': 'btn cbi-button cbi-button-apply',
						'style': isCtrl ? '' : 'display:none;',
						'click': function() { self.handleSyncAll(); }
					}, _('Đồng bộ tất cả')),
					E('button', {
						'class': 'btn cbi-button cbi-button-action',
						'click': function() { self.refreshNow(); }
					}, _('Làm mới'))
				])
			]),

			E('div', { 'id': 'wm-kpi-container', 'class': 'wm-kpi-grid' }),

			E('div', { 'class': 'wm-card' }, [
				E('h3', { 'class': 'wm-card-title' }, [
					E('span', {}, _('Cây kết nối các Cục Mesh (Topology)')),
					E('span', { 'style': 'font-size:0.78rem;font-weight:400;opacity:0.75;' },
						_('Nét liền xanh: Dây LAN • Nét đứt: WiFi không dây'))
				]),
				E('div', { 'id': 'wm-topo-container', 'class': 'wm-topo-box' })
			]),

			E('div', { 'class': 'wm-card' }, [
				E('h3', { 'class': 'wm-card-title' }, _('Danh sách các Cục Mesh')),
				E('div', { 'id': 'wm-nodes-container', 'class': 'wm-nodes-grid' })
			]),

			E('div', { 'class': 'wm-card' }, [
				E('h3', { 'class': 'wm-card-title' }, _('Thiết bị đang kết nối toàn mạng')),
				E('div', { 'class': 'wm-toolbar' }, [ searchInput, nodeFilter, bandFilter ]),
				E('div', { 'id': 'wm-clients-table-wrap', 'class': 'wm-table-scroll' })
			])
		]);

		requestAnimationFrame(function() {
			self.updateDashboard(data);
		});

		poll.add(function() {
			return self.refreshNow();
		}, 5);

		return root;
	},

	handleSave: null,
	handleSaveApply: null,
	handleReset: null
});
