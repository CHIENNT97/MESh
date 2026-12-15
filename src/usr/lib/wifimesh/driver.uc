'use strict';

import { readfile, writefile, popen, access, lsdir, glob } from 'fs';
import * as uci from 'uci';
import * as ubus from 'ubus';

function trimStr(s) {
	return replace(s ?? '', /^\s+|\s+$/g, '');
}

function readTrim(path) {
	let s = readfile(path);
	return s ? trimStr(s) : '';
}

function isValidMac(mac) {
	return type(mac) == 'string' && match(mac, /^([0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}$/) != null;
}

function isValidIfname(ifname) {
	return type(ifname) == 'string' && match(ifname, /^[a-zA-Z0-9._-]+$/) != null;
}

function ipToInt(ip) {
	let parts = split(ip ?? '', '.');
	if (length(parts) != 4)
		return null;
	let n = 0;
	for (let i = 0; i < 4; i++) {
		let p = int(parts[i]);
		if (p < 0 || p > 255)
			return null;
		n = ((n << 8) | p) & 0xffffffff;
	}
	return n;
}

function intToIp(n) {
	return sprintf('%d.%d.%d.%d',
		(n >> 24) & 0xff,
		(n >> 16) & 0xff,
		(n >> 8) & 0xff,
		n & 0xff
	);
}

function calcBroadcast(ip, maskBits) {
	let ipInt = ipToInt(ip);
	if (ipInt == null)
		return '255.255.255.255';
	let m = int(maskBits ?? 24);
	if (m <= 0 || m >= 32)
		return '255.255.255.255';
	let maskInt = ((0xffffffff << (32 - m)) & 0xffffffff);
	let bcast = ((ipInt & maskInt) | ((~maskInt) & 0xffffffff)) & 0xffffffff;
	return intToIp(bcast);
}

function inferRadioBand(sec) {
	if (sec.band == '2g' || sec.band == '5g' || sec.band == '6g')
		return sec.band;
	if (sec.hwmode == '11g' || sec.hwmode == '11b' || sec.hwmode == '11ng')
		return '2g';
	if (sec.hwmode == '11a' || sec.hwmode == '11na' || sec.hwmode == '11ac')
		return '5g';
	let phy = '' + (sec.phy ?? '');
	if (match(phy, /^rax/))
		return '5g';
	if (match(phy, /^ra0/))
		return '2g';
	let ch = int(sec.channel ?? 0);
	if (ch > 0 && ch <= 14)
		return '2g';
	if (ch > 14)
		return '5g';
	return '2g';
}

export function detectDriver(ctx) {
	let c = ctx || uci.cursor();
	c.load('wireless');
	let driverType = 'mac80211';
	let radios = [];

	c.foreach('wireless', 'wifi-device', function(s) {
		if (s.type == 'mtwifi')
			driverType = 'mtwifi';
		push(radios, {
			section: s['.name'],
			type: s.type || 'mac80211',
			band: inferRadioBand(s),
			phy: s.phy || '',
			path: s.path || '',
			channel: s.channel || 'auto',
			htmode: s.htmode || '',
			country: s.country || '',
			dbdc_main: (s.dbdc_main == '1')
		});
	});

	return {
		type: driverType,
		radios: radios
	};
};

export function getLanInfo(u) {
	let conn = u || ubus.connect();
	let lanIp = '';
	let lanMask = 24;
	let lanDev = 'br-lan';

	if (conn) {
		let st = conn.call('network.interface.lan', 'status', {});
		if (st && st['ipv4-address'] && length(st['ipv4-address']) > 0) {
			lanIp = st['ipv4-address'][0].address || '';
			lanMask = st['ipv4-address'][0].mask ?? 24;
		}
		if (st && st.l3_device)
			lanDev = st.l3_device;
	}

	let mac = readTrim('/sys/class/net/' + lanDev + '/address');
	if (!mac || mac == '00:00:00:00:00:00')
		mac = readTrim('/sys/class/net/eth0/address');
	if (!mac || mac == '00:00:00:00:00:00')
		mac = readTrim('/sys/class/net/ra0/address');
	let nodeId = uc(mac || '00:00:00:00:00:00');

	let hostname = readTrim('/proc/sys/kernel/hostname') || 'OpenWrt';
	let model = readTrim('/tmp/sysinfo/model');
	if (!model && conn) {
		let board = conn.call('system', 'board', {});
		model = board?.model || 'OpenWrt Router';
	}

	let uptimeStr = readTrim('/proc/uptime');
	let uptime = int(split(uptimeStr, ' ')[0] ?? 0);

	let loadStr = readTrim('/proc/loadavg');
	let load1 = split(loadStr, ' ')[0] ?? '0.00';

	let memInfo = readfile('/proc/meminfo') || '';
	let memTotal = 0, memAvail = 0;
	for (let line in split(memInfo, '\n')) {
		let m1 = match(line, /^MemTotal:\s+(\d+)/);
		if (m1) memTotal = int(m1[1]);
		let m2 = match(line, /^MemAvailable:\s+(\d+)/);
		if (m2) memAvail = int(m2[1]);
	}
	let memTotalMb = int(memTotal / 1024);
	let memUsedPct = (memTotal > 0) ? int(((memTotal - memAvail) * 100) / memTotal) : 0;

	return {
		node_id: nodeId,
		hostname: hostname,
		model: model,
		ip: lanIp,
		mask: lanMask,
		broadcast: calcBroadcast(lanIp, lanMask),
		lan_dev: lanDev,
		uptime: uptime,
		load: load1,
		mem_total_mb: memTotalMb,
		mem_used_pct: memUsedPct
	};
};

export function getLeaseMap() {
	let map = {};
	let leases = readfile('/tmp/dhcp.leases') || '';
	for (let line in split(leases, '\n')) {
		let cols = split(trimStr(line), /\s+/);
		if (length(cols) >= 4) {
			let mac = uc(cols[1]);
			map[mac] = {
				ip: cols[2] || '',
				hostname: (cols[3] && cols[3] != '*') ? cols[3] : ''
			};
		}
	}

	let arp = readfile('/proc/net/arp') || '';
	for (let line in split(arp, '\n')) {
		let cols = split(trimStr(line), /\s+/);
		if (length(cols) >= 4 && isValidMac(cols[3])) {
			let mac = uc(cols[3]);
			if (!map[mac])
				map[mac] = { ip: cols[0], hostname: '' };
			else if (!map[mac].ip)
				map[mac].ip = cols[0];
		}
	}
	return map;
};

function inferIfaceBand(ifname, info) {
	let freq = int(info?.frequency ?? 0);
	if (freq >= 5925)
		return '6g';
	if (freq >= 4900)
		return '5g';
	if (freq >= 2400 && freq <= 2500)
		return '2g';
	let ch = int(info?.channel ?? 0);
	if (ch > 14)
		return '5g';
	if (match(ifname, /^rax|^apclix/))
		return '5g';
	return '2g';
}

function isWirelessPort(name) {
	return match(name, /^(ra|rax|apcli|apclix|wds|mesh|wlan|phy)/) != null;
}

function detectEthernetBackhaul(lanDev, role) {
	let brifDir = '/sys/class/net/' + lanDev + '/brif';
	let ports = lsdir(brifDir);
	if (ports) {
		for (let p in ports) {
			if (p == '.' || p == '..' || isWirelessPort(p))
				continue;
			let carrier = readTrim('/sys/class/net/' + p + '/carrier');
			if (carrier == '1') {
				let spd = int(readTrim('/sys/class/net/' + p + '/speed'));
				return {
					type: 'ethernet',
					iface: p,
					link_speed: spd > 0 ? spd : 1000
				};
			}
		}
	}
	if (role == 'controller') {
		let wanCarrier = readTrim('/sys/class/net/wan/carrier');
		if (wanCarrier == '1') {
			let spd = int(readTrim('/sys/class/net/wan/speed'));
			return {
				type: 'ethernet',
				iface: 'wan',
				link_speed: spd > 0 ? spd : 1000
			};
		}
	}
	return { type: 'none', iface: '', link_speed: 0 };
}

export function collectRadiosAndClients(u, role) {
	let conn = u || ubus.connect();
	let leases = getLeaseMap();
	let radios = [];
	let clients = [];
	let wirelessBh = null;

	if (!conn)
		return { radios: radios, clients: clients, backhaul: { type: 'none' } };

	let devRes = conn.call('iwinfo', 'devices', {});
	let devList = devRes?.devices || [];

	for (let ifname in devList) {
		let info = conn.call('iwinfo', 'info', { device: ifname });
		if (!info)
			continue;

		let band = inferIfaceBand(ifname, info);
		if (info.mode == 'Master') {
			let assocRes = conn.call('iwinfo', 'assoclist', { device: ifname });
			let assocList = assocRes?.results || [];

			push(radios, {
				ifname: ifname,
				ssid: info.ssid || '',
				bssid: uc(info.bssid || ''),
				band: band,
				channel: int(info.channel ?? 0),
				htmode: info.htmode || '',
				txpower: int(info.txpower ?? 0),
				bitrate_mbps: info.bitrate ? int(info.bitrate / 1000) : 0,
				clients_count: length(assocList)
			});

			for (let c in assocList) {
				let mac = uc(c.mac || '');
				let linfo = leases[mac] || {};
				let txRate = c.tx?.rate ? int(c.tx.rate / 1000) : 0;
				let rxRate = c.rx?.rate ? int(c.rx.rate / 1000) : 0;

				push(clients, {
					mac: mac,
					ip: linfo.ip || '',
					hostname: linfo.hostname || '',
					ifname: ifname,
					band: band,
					ssid: info.ssid || '',
					bssid: uc(info.bssid || ''),
					signal: int(c.signal ?? -99),
					noise: int(c.noise ?? 0),
					tx_rate_mbps: txRate,
					rx_rate_mbps: rxRate,
					connected_time: int(c.connected_time ?? 0),
					he: !!(c.tx?.he || c.rx?.he),
					vht: !!(c.tx?.vht || c.rx?.vht)
				});
			}
		} else if (info.mode == 'Client') {
			let bssid = uc(info.bssid || '');
			if (info.ssid && length(info.ssid) > 0 && bssid != '' && bssid != '00:00:00:00:00:00') {
				wirelessBh = {
					type: 'wireless',
					iface: ifname,
					band: band,
					ssid: info.ssid,
					bssid: bssid,
					signal: int(info.signal ?? -70),
					bitrate_mbps: info.bitrate ? int(info.bitrate / 1000) : 0
				};
			}
		}
	}

	let backhaul = wirelessBh || detectEthernetBackhaul('br-lan', role);
	return {
		radios: radios,
		clients: clients,
		backhaul: backhaul
	};
};

function mapScanEncryption(enc) {
	if (!enc || !enc.enabled)
		return 'none';
	let auths = enc.authentication || [];
	let hasSae = false, hasPsk = false;
	for (let a in auths) {
		if (a == 'sae') hasSae = true;
		if (a == 'psk') hasPsk = true;
	}
	if (hasSae && hasPsk) return 'sae-mixed';
	if (hasSae) return 'sae';
	return 'psk2';
}

export function scanWifi(u, bandFilter) {
	let conn = u || ubus.connect();
	if (!conn)
		return [];

	let devRes = conn.call('iwinfo', 'devices', {});
	let devList = devRes?.devices || [];
	let targets = [];
	let seenBand = {};

	for (let ifname in devList) {
		let info = conn.call('iwinfo', 'info', { device: ifname });
		if (!info)
			continue;
		let band = inferIfaceBand(ifname, info);
		if (bandFilter && bandFilter != '' && bandFilter != 'all' && band != bandFilter)
			continue;
		if (info.mode == 'Master' && !seenBand[band]) {
			seenBand[band] = ifname;
			push(targets, { ifname: ifname, band: band });
		}
	}

	// Fallback if no Master iface found
	if (length(targets) == 0) {
		for (let ifname in devList) {
			let info = conn.call('iwinfo', 'info', { device: ifname });
			if (!info) continue;
			let band = inferIfaceBand(ifname, info);
			if (bandFilter && bandFilter != '' && bandFilter != 'all' && band != bandFilter)
				continue;
			if (!seenBand[band]) {
				seenBand[band] = ifname;
				push(targets, { ifname: ifname, band: band });
			}
		}
	}

	let byBssid = {};
	for (let t in targets) {
		let res = conn.call('iwinfo', 'scan', { device: t.ifname });
		let list = res?.results || [];
		for (let r in list) {
			let bssid = uc(r.bssid || '');
			if (!bssid || bssid == '00:00:00:00:00:00')
				continue;
			let band = (r.band == 5) ? '5g' : ((r.band == 6) ? '6g' : ((r.band == 2) ? '2g' : (int(r.channel ?? 0) > 14 ? '5g' : t.band)));
			let sig = int(r.signal ?? -99);
			if (!byBssid[bssid] || sig > byBssid[bssid].signal) {
				byBssid[bssid] = {
					ssid: r.ssid || '',
					bssid: bssid,
					band: band,
					channel: int(r.channel ?? 0),
					signal: sig,
					quality: int(r.quality ?? 0),
					encryption: mapScanEncryption(r.encryption)
				};
			}
		}
	}

	let out = values(byBssid);
	sort(out, (a, b) => b.signal - a.signal);
	return out;
};

function mapCliEncryption(encText) {
	let s = lc(encText ?? '');
	if (!s || s == 'none' || match(s, /none/))
		return 'none';
	let hasSae = (match(s, /sae/) != null);
	let hasPsk = (match(s, /psk/) != null);
	if (hasSae && hasPsk) return 'sae-mixed';
	if (hasSae) return 'sae';
	return 'psk2';
}

export function getScanTargets(ctx, bandFilter) {
	let wantAll = (!bandFilter || bandFilter == '' || bandFilter == 'all');
	let want2g = (wantAll || bandFilter == '2g');
	let want5g = (wantAll || bandFilter == '5g');
	let seenBand = {};
	let targets = [];

	let addTarget = (band, ifname) => {
		if (!ifname || !isValidIfname(ifname) || seenBand[band])
			return;
		if ((band == '2g' && want2g) || (band == '5g' && want5g)) {
			seenBand[band] = true;
			push(targets, { band: band, ifname: ifname });
		}
	};

	let raw = readfile('/tmp/wifimesh_state.json');
	if (raw) {
		try {
			let st = json(raw);
			for (let r in (st?.local?.radios || [])) {
				if (r.band && r.ifname)
					addTarget(r.band, r.ifname);
			}
		} catch (e) {}
	}

	let drv = detectDriver(ctx);
	for (let r in drv.radios) {
		if (r.phy)
			addTarget(r.band, r.phy);
	}
	if (drv.type == 'mtwifi') {
		addTarget('5g', 'rax0');
		addTarget('2g', 'ra0');
	}

	if (length(targets) == 0) {
		let netDevs = lsdir('/sys/class/net');
		if (netDevs) {
			for (let d in netDevs) {
				if (match(d, /^(phy\d+-ap\d+|wlan\d+)$/)) {
					let b = match(d, /phy1|wlan1/) ? '5g' : '2g';
					addTarget(b, d);
				}
			}
		}
	}

	return targets;
};

function isMeshCandidate(ssid, bssid, meshHints) {
	let hints = meshHints || {};
	if (hints.bssid_set && hints.bssid_set[bssid])
		return true;
	let s = lc(ssid ?? '');
	if (s == '')
		return false;
	if (hints.ssid_set && hints.ssid_set[s])
		return true;
	if (match(s, /mesh/) != null)
		return true;
	return false;
}

export function parseIwinfoScan(raw, fallbackBand, meshHints) {
	let byBssid = {};
	let cur = null;
	let flushCell = () => {
		if (!cur || !cur.bssid || cur.bssid == '00:00:00:00:00:00')
			return;
		cur.is_mesh = isMeshCandidate(cur.ssid, cur.bssid, meshHints);
		let b = cur.bssid;
		if (!byBssid[b] || cur.signal > byBssid[b].signal)
			byBssid[b] = cur;
	};

	for (let line in split(raw || '', '\n')) {
		let mCell = match(line, /^\s*Cell \d+ - Address:\s*([0-9A-Fa-f:]{17})/);
		if (mCell) {
			flushCell();
			cur = {
				ssid: '',
				bssid: uc(mCell[1]),
				band: fallbackBand || '5g',
				channel: 0,
				signal: -99,
				quality: 0,
				encryption: 'psk2',
				is_mesh: false
			};
			continue;
		}
		if (!cur)
			continue;

		let mSsid = match(line, /^\s*ESSID:\s*"(.*)"\s*$/);
		if (mSsid) {
			cur.ssid = mSsid[1];
			continue;
		}

		let mBand = match(line, /Band:\s*([0-9.]+)\s*GHz/);
		if (mBand)
			cur.band = (substr(mBand[1], 0, 1) == '5') ? '5g' : ((substr(mBand[1], 0, 1) == '6') ? '6g' : '2g');

		let mCh = match(line, /Band:.*Channel:\s*(\d+)/) || match(line, /^\s*Mode:.*Channel:\s*(\d+)/);
		if (mCh)
			cur.channel = int(mCh[1]);

		let mSig = match(line, /Signal:\s*(-?\d+)\s*dBm/);
		if (mSig)
			cur.signal = int(mSig[1]);

		let mQual = match(line, /Quality:\s*(\d+)\//);
		if (mQual)
			cur.quality = int(mQual[1]);

		let mEnc = match(line, /^\s*Encryption:\s*(.+)$/);
		if (mEnc)
			cur.encryption = mapCliEncryption(mEnc[1]);
	}
	flushCell();

	return values(byBssid);
};

export function sortScanResults(list) {
	sort(list, (a, b) => {
		let ma = a.is_mesh ? 1 : 0;
		let mb = b.is_mesh ? 1 : 0;
		if (ma != mb)
			return mb - ma;
		return (b.signal ?? -99) - (a.signal ?? -99);
	});
	return list;
};

export function scanWifiCli(ctx, bandFilter, meshHints) {
	let targets = getScanTargets(ctx, bandFilter);
	let byBssid = {};
	for (let t in targets) {
		let fd = popen('/usr/bin/iwinfo ' + t.ifname + ' scan 2>/dev/null', 'r');
		if (!fd)
			continue;
		let raw = fd.read('all') || '';
		fd.close();
		for (let item in parseIwinfoScan(raw, t.band, meshHints)) {
			let b = item.bssid;
			if (!byBssid[b] || item.signal > byBssid[b].signal)
				byBssid[b] = item;
		}
	}
	return sortScanResults(values(byBssid));
};

function sanitizeHtmode(htmode, band, driverType) {
	let h = htmode || (band == '5g' ? 'HE80' : 'HE40');
	if (driverType == 'mac80211') {
		if (band == '2g' && (h == 'HE80' || h == 'HE160' || h == 'VHT80' || h == 'VHT160'))
			return 'HE40';
	}
	return h;
}

function updateMtwifiDatWnm(enableWnm) {
	let files = glob('/etc/wireless/mediatek/*.dat');
	if (!files || length(files) == 0)
		return;
	let val = enableWnm ? '1' : '0';
	for (let f in files) {
		if (match(f, /sku/))
			continue;
		let content = readfile(f);
		if (!content)
			continue;
		let lines = split(content, '\n');
		let found = false;
		for (let i = 0; i < length(lines); i++) {
			if (substr(lines[i], 0, 10) == 'WNMEnable=') {
				lines[i] = 'WNMEnable=' + val;
				found = true;
			}
		}
		if (!found)
			push(lines, 'WNMEnable=' + val);
		let updated = join('\n', lines);
		if (updated != content)
			writefile(f, updated);
	}
}

export function applyMeshConfig(profile, ctx) {
	let c = ctx || uci.cursor();
	c.load('wireless');

	let drv = detectDriver(c);
	let role = profile.role || 'controller';
	let wifi = profile.wifi || {};
	let bh = profile.backhaul || {};
	let roam = profile.roaming || {};

	let unified = (wifi.unified_ssid == '1' || wifi.unified_ssid == true);
	let enc = wifi.encryption || 'psk2';
	let key = wifi.key || '';
	let hidden = (wifi.hidden == '1') ? '1' : '0';
	let country = wifi.country || 'VN';

	let kOn = (roam.ieee80211k == '1') ? '1' : '0';
	let rOn = (roam.ieee80211r == '1') ? '1' : '0';
	let vOn = (roam.ieee80211v == '1') ? '1' : '0';
	let mobDom = (roam.mobility_domain && match(roam.mobility_domain, /^[0-9a-fA-F]{4}$/)) ? lc(roam.mobility_domain) : '4f57';
	let bandSteer = (roam.band_steering == '1') ? '1' : '0';

	// 1. Update wifi-device sections
	let bhBand = bh.band || '5g';
	let bhChan = int(bh.channel ?? 0);
	let devByBand = {};
	for (let rad in drv.radios) {
		if (!devByBand[rad.band])
			devByBand[rad.band] = rad.section;

		c.set('wireless', rad.section, 'country', country);
		if (rad.band == '2g') {
			if (bh.mode == 'wireless' && bhBand == '2g' && bhChan > 0 && bhChan <= 14)
				c.set('wireless', rad.section, 'channel', '' + bhChan);
			else if (wifi.channel_2g)
				c.set('wireless', rad.section, 'channel', wifi.channel_2g);
			if (wifi.htmode_2g) c.set('wireless', rad.section, 'htmode', sanitizeHtmode(wifi.htmode_2g, '2g', drv.type));
		} else if (rad.band == '5g') {
			if (bh.mode == 'wireless' && bhBand == '5g' && bhChan > 14)
				c.set('wireless', rad.section, 'channel', '' + bhChan);
			else if (wifi.channel_5g)
				c.set('wireless', rad.section, 'channel', wifi.channel_5g);
			if (wifi.htmode_5g) c.set('wireless', rad.section, 'htmode', sanitizeHtmode(wifi.htmode_5g, '5g', drv.type));
		}
		if (drv.type == 'mtwifi' && rad.dbdc_main) {
			c.set('wireless', rad.section, 'bandsteering', bandSteer);
		}
	}

	// 2. Map existing AP wifi-iface per device (excluding mesh_bh_ap / mesh_bh_sta)
	let apByDev = {};
	c.foreach('wireless', 'wifi-iface', function(s) {
		let name = s['.name'];
		if (name == 'mesh_bh_ap' || name == 'mesh_bh_sta')
			return;
		if (s.mode == 'ap' && s.device && !apByDev[s.device])
			apByDev[s.device] = name;
	});

	for (let rad in drv.radios) {
		let devSec = rad.section;
		let ifaceSec = apByDev[devSec];
		if (!ifaceSec) {
			ifaceSec = 'mesh_ap_' + rad.band;
			c.set('wireless', ifaceSec, 'wifi-iface');
		}
		let targetSsid = unified ? (wifi.ssid || 'HomeMesh') :
			(rad.band == '5g' ? (wifi.ssid_5g || wifi.ssid || 'HomeMesh-5G') : (wifi.ssid_2g || wifi.ssid || 'HomeMesh-2.4G'));

		c.set('wireless', ifaceSec, 'device', devSec);
		c.set('wireless', ifaceSec, 'network', 'lan');
		c.set('wireless', ifaceSec, 'mode', 'ap');
		c.set('wireless', ifaceSec, 'ssid', targetSsid);
		c.set('wireless', ifaceSec, 'encryption', enc);
		if (enc != 'none' && enc != 'owe' && length(key) >= 8)
			c.set('wireless', ifaceSec, 'key', key);
		else
			c.delete('wireless', ifaceSec, 'key');
		c.set('wireless', ifaceSec, 'hidden', hidden);
		c.set('wireless', ifaceSec, 'disabled', '0');

		// Driver-specific 802.11k/v/r & steering options
		if (drv.type == 'mtwifi') {
			c.set('wireless', ifaceSec, 'ieee80211k', kOn);
			c.set('wireless', ifaceSec, 'ieee80211r', rOn);
			if (roam.kick_rssi && int(roam.kick_rssi) < 0)
				c.set('wireless', ifaceSec, 'kicklow', '' + roam.kick_rssi);
			else
				c.delete('wireless', ifaceSec, 'kicklow');
			if (roam.assoc_rssi && int(roam.assoc_rssi) < 0)
				c.set('wireless', ifaceSec, 'assocthres', '' + roam.assoc_rssi);
			else
				c.delete('wireless', ifaceSec, 'assocthres');
			if (roam.steering_threshold && int(roam.steering_threshold) < 0)
				c.set('wireless', ifaceSec, 'steeringthresold', '' + roam.steering_threshold);

			// Clean mac80211-only options
			for (let opt in ['mobility_domain', 'ft_over_ds', 'ft_psk_generate_local', 'rrm_neighbor_report', 'rrm_beacon_report', 'ieee80211v', 'bss_transition', 'wnm_sleep_mode', 'time_advertisement', 'wds'])
				c.delete('wireless', ifaceSec, opt);
		} else {
			c.set('wireless', ifaceSec, 'ieee80211k', kOn);
			c.set('wireless', ifaceSec, 'rrm_neighbor_report', kOn);
			c.set('wireless', ifaceSec, 'rrm_beacon_report', kOn);
			c.set('wireless', ifaceSec, 'ieee80211r', rOn);
			if (rOn == '1') {
				c.set('wireless', ifaceSec, 'mobility_domain', mobDom);
				c.set('wireless', ifaceSec, 'ft_over_ds', '0');
				c.set('wireless', ifaceSec, 'ft_psk_generate_local', '1');
			}
			c.set('wireless', ifaceSec, 'ieee80211v', vOn);
			c.set('wireless', ifaceSec, 'bss_transition', vOn);
			c.set('wireless', ifaceSec, 'wnm_sleep_mode', vOn);
			c.set('wireless', ifaceSec, 'time_advertisement', '2');

			// Enable WDS on AP so mac80211 wireless backhaul STA can bridge L2 cleanly
			if (rad.band == (bh.band || '5g') && (bh.dedicated_bh != '1'))
				c.set('wireless', ifaceSec, 'wds', '1');
			else
				c.delete('wireless', ifaceSec, 'wds');

			// Clean mtwifi-only options
			for (let opt in ['kicklow', 'assocthres', 'steeringthresold'])
				c.delete('wireless', ifaceSec, opt);
		}
	}

	// 3. Dedicated hidden Backhaul AP on Controller (optional)
	let bhDev = devByBand[bhBand] || devByBand['5g'] || devByBand['2g'];
	if (role == 'controller' && bh.dedicated_bh == '1' && bhDev && bh.bh_ssid && length(bh.bh_key ?? '') >= 8) {
		c.set('wireless', 'mesh_bh_ap', 'wifi-iface');
		c.set('wireless', 'mesh_bh_ap', 'device', bhDev);
		c.set('wireless', 'mesh_bh_ap', 'network', 'lan');
		c.set('wireless', 'mesh_bh_ap', 'mode', 'ap');
		c.set('wireless', 'mesh_bh_ap', 'ssid', bh.bh_ssid);
		c.set('wireless', 'mesh_bh_ap', 'encryption', 'psk2');
		c.set('wireless', 'mesh_bh_ap', 'key', bh.bh_key);
		c.set('wireless', 'mesh_bh_ap', 'hidden', '1');
		c.set('wireless', 'mesh_bh_ap', 'disabled', '0');
		if (drv.type == 'mac80211')
			c.set('wireless', 'mesh_bh_ap', 'wds', '1');
	} else {
		c.delete('wireless', 'mesh_bh_ap');
	}

	// 4. Wireless Backhaul STA (ApCli on mtwifi / WDS STA on mac80211)
	let staSsid = bh.ssid || '';
	let staKey = bh.key || '';
	let staEnc = bh.encryption || 'psk2';
	if (bh.mode == 'wireless' && bhDev && staSsid != '') {
		c.set('wireless', 'mesh_bh_sta', 'wifi-iface');
		c.set('wireless', 'mesh_bh_sta', 'device', bhDev);
		c.set('wireless', 'mesh_bh_sta', 'network', 'lan');
		c.set('wireless', 'mesh_bh_sta', 'mode', 'sta');
		c.set('wireless', 'mesh_bh_sta', 'ssid', staSsid);
		if (bh.bssid && isValidMac(bh.bssid))
			c.set('wireless', 'mesh_bh_sta', 'bssid', uc(bh.bssid));
		else
			c.delete('wireless', 'mesh_bh_sta', 'bssid');
		c.set('wireless', 'mesh_bh_sta', 'encryption', staEnc);
		if (staEnc != 'none' && length(staKey) >= 8)
			c.set('wireless', 'mesh_bh_sta', 'key', staKey);
		else
			c.delete('wireless', 'mesh_bh_sta', 'key');
		c.set('wireless', 'mesh_bh_sta', 'disabled', '0');
		if (drv.type == 'mac80211')
			c.set('wireless', 'mesh_bh_sta', 'wds', '1');
		else
			c.delete('wireless', 'mesh_bh_sta', 'wds');
	} else {
		c.delete('wireless', 'mesh_bh_sta');
	}

	c.commit('wireless');

	if (drv.type == 'mtwifi')
		updateMtwifiDatWnm(vOn == '1');

	// 5. Agent Bridge Mode (disable DHCP server ONLY on Agent; restore on Controller if previously disabled)
	c.load('dhcp');
	if (role == 'agent' && bh.agent_bridge_mode == '1') {
		c.set('dhcp', 'lan', 'ignore', '1');
		c.set('dhcp', 'lan', 'dhcpv6', 'disabled');
		c.set('dhcp', 'lan', 'ra', 'disabled');
		c.commit('dhcp');
	} else if (role == 'controller' && c.get('dhcp', 'lan', 'ignore') == '1') {
		c.delete('dhcp', 'lan', 'ignore');
		c.set('dhcp', 'lan', 'ra', 'server');
		c.commit('dhcp');
	}

	// Trigger asynchronous WiFi & service reload so RPC call completes cleanly
	system('(sleep 1; wifi reload; /etc/init.d/dnsmasq reload 2>/dev/null; /etc/init.d/wifimesh reload) >/dev/null 2>&1 &');
	return { ok: true, driver: drv.type };
};

export function kickClient(u, driverType, ifname, mac, neighborBssids) {
	if (!isValidIfname(ifname) || !isValidMac(mac))
		return { ok: false, error: 'Invalid interface or MAC address' };

	let conn = u || ubus.connect();
	let macUp = uc(mac);

	if (driverType == 'mtwifi') {
		let cmd = sprintf('iwpriv %s set DisConnectSta=%s >/dev/null 2>&1', ifname, macUp);
		let rc = system(cmd);
		return { ok: rc == 0, method: 'iwpriv' };
	}

	if (conn) {
		let obj = 'hostapd.' + ifname;
		if (neighborBssids && length(neighborBssids) > 0) {
			let res = conn.call(obj, 'bss_transition_request', {
				addr: macUp,
				disassociation_imminent: true,
				disassociation_timer: 10,
				validity_period: 30,
				abridged: true,
				neighbors: neighborBssids
			});
			if (res != null)
				return { ok: true, method: 'bss_transition_request' };
		}
		let delRes = conn.call(obj, 'del_client', {
			addr: macUp,
			reason: 5,
			deauth: true,
			ban_time: 3000
		});
		return { ok: delRes != null, method: 'del_client' };
	}

	return { ok: false, error: 'ubus unavailable' };
};
