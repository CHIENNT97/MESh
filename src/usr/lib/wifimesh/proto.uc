'use strict';

import { readfile } from 'fs';
import * as uci from 'uci';
import * as sock from 'socket';
import { sign_packet, verify_packet } from '/usr/lib/wifimesh/crypto.uc';

export function randomNonce() {
	let buf = readfile('/dev/urandom', 8);
	if (buf && length(buf) >= 8) {
		let s = '';
		for (let i = 0; i < 8; i++)
			s += sprintf('%02x', ord(buf, i));
		return s;
	}
	return sprintf('%08x', time());
};

export function loadMeshConfig(ctx) {
	let c = ctx || uci.cursor();
	c.load('wifimesh');

	let g = (sec, opt, defVal) => {
		let v = c.get('wifimesh', sec, opt);
		return (v != null && v != '') ? ('' + v) : defVal;
	};

	return {
		main: {
			enabled: g('main', 'enabled', '1'),
			role: g('main', 'role', 'controller'),
			mesh_id: g('main', 'mesh_id', 'HomeMesh'),
			mesh_key: g('main', 'mesh_key', ''),
			controller_ip: g('main', 'controller_ip', ''),
			auto_sync: g('main', 'auto_sync', '1'),
			config_version: int(g('main', 'config_version', '1')),
			heartbeat_interval: int(g('main', 'heartbeat_interval', '10')),
			udp_port: int(g('main', 'udp_port', '19520')),
			tcp_port: int(g('main', 'tcp_port', '19521'))
		},
		wifi: {
			unified_ssid: g('wifi', 'unified_ssid', '1'),
			ssid: g('wifi', 'ssid', 'HomeMesh'),
			ssid_2g: g('wifi', 'ssid_2g', 'HomeMesh-2.4G'),
			ssid_5g: g('wifi', 'ssid_5g', 'HomeMesh-5G'),
			encryption: g('wifi', 'encryption', 'psk2'),
			key: g('wifi', 'key', ''),
			channel_2g: g('wifi', 'channel_2g', 'auto'),
			htmode_2g: g('wifi', 'htmode_2g', 'HE40'),
			channel_5g: g('wifi', 'channel_5g', '36'),
			htmode_5g: g('wifi', 'htmode_5g', 'HE160'),
			country: g('wifi', 'country', 'VN'),
			hidden: g('wifi', 'hidden', '0')
		},
		backhaul: {
			mode: g('backhaul', 'mode', 'ethernet'),
			band: g('backhaul', 'band', '5g'),
			channel: g('backhaul', 'channel', ''),
			ssid: g('backhaul', 'ssid', ''),
			bssid: g('backhaul', 'bssid', ''),
			encryption: g('backhaul', 'encryption', 'psk2'),
			key: g('backhaul', 'key', ''),
			dedicated_bh: g('backhaul', 'dedicated_bh', '0'),
			bh_ssid: g('backhaul', 'bh_ssid', 'HomeMesh-BH'),
			bh_key: g('backhaul', 'bh_key', ''),
			agent_bridge_mode: g('backhaul', 'agent_bridge_mode', '1')
		},
		roaming: {
			ieee80211r: g('roaming', 'ieee80211r', '1'),
			mobility_domain: g('roaming', 'mobility_domain', '4f57'),
			ieee80211k: g('roaming', 'ieee80211k', '1'),
			ieee80211v: g('roaming', 'ieee80211v', '1'),
			band_steering: g('roaming', 'band_steering', '1'),
			kick_rssi: g('roaming', 'kick_rssi', '-75'),
			assoc_rssi: g('roaming', 'assoc_rssi', '-78'),
			steering_threshold: g('roaming', 'steering_threshold', '-65'),
			single_node_guard: g('roaming', 'single_node_guard', '1')
		}
	};
};

export function buildProfilePayload(cfg) {
	return {
		config_version: cfg.main.config_version,
		wifi: cfg.wifi,
		roaming: cfg.roaming,
		backhaul_ap: {
			dedicated_bh: cfg.backhaul.dedicated_bh,
			bh_ssid: cfg.backhaul.bh_ssid,
			bh_key: cfg.backhaul.bh_key,
			band: cfg.backhaul.band
		}
	};
};

export function saveAppliedProfile(payload, ctx) {
	let c = ctx || uci.cursor();
	c.load('wifimesh');

	if (payload.config_version != null)
		c.set('wifimesh', 'main', 'config_version', '' + int(payload.config_version));

	let w = payload.wifi || {};
	for (let k in ['unified_ssid', 'ssid', 'ssid_2g', 'ssid_5g', 'encryption', 'key', 'channel_2g', 'htmode_2g', 'channel_5g', 'htmode_5g', 'country', 'hidden']) {
		if (w[k] != null)
			c.set('wifimesh', 'wifi', k, '' + w[k]);
	}

	let r = payload.roaming || {};
	for (let k in ['ieee80211r', 'mobility_domain', 'ieee80211k', 'ieee80211v', 'band_steering', 'kick_rssi', 'assoc_rssi', 'steering_threshold', 'single_node_guard']) {
		if (r[k] != null)
			c.set('wifimesh', 'roaming', k, '' + r[k]);
	}

	let bhAp = payload.backhaul_ap || {};
	if (bhAp.dedicated_bh == '1' && bhAp.bh_ssid && bhAp.bh_key) {
		c.set('wifimesh', 'backhaul', 'dedicated_bh', '1');
		c.set('wifimesh', 'backhaul', 'bh_ssid', '' + bhAp.bh_ssid);
		c.set('wifimesh', 'backhaul', 'bh_key', '' + bhAp.bh_key);
		if (c.get('wifimesh', 'backhaul', 'mode') == 'wireless') {
			c.set('wifimesh', 'backhaul', 'ssid', '' + bhAp.bh_ssid);
			c.set('wifimesh', 'backhaul', 'key', '' + bhAp.bh_key);
			c.set('wifimesh', 'backhaul', 'encryption', 'psk2');
		}
	} else if (bhAp.dedicated_bh == '0') {
		c.set('wifimesh', 'backhaul', 'dedicated_bh', '0');
	}

	c.commit('wifimesh');
};

export function makeSignedControlFrame(meshId, meshKey, cmd, data) {
	let ts = time();
	let nonce = randomNonce();
	let dataJson = sprintf('%J', data ?? {});
	let signInput = sprintf('%s|%s|%d|%s|%s', meshId, cmd, ts, nonce, dataJson);
	let sig = sign_packet(meshKey, signInput);
	return sprintf('%J\n', {
		mesh_id: meshId,
		cmd: cmd,
		ts: ts,
		nonce: nonce,
		data_json: dataJson,
		sig: sig
	});
};

export function verifySignedControlFrame(frame, meshId, meshKey) {
	if (type(frame) != 'object')
		return { ok: false, error: 'Invalid JSON frame' };
	if (frame.mesh_id != meshId)
		return { ok: false, error: 'Mesh ID mismatch' };
	if (type(frame.cmd) != 'string' || type(frame.data_json) != 'string')
		return { ok: false, error: 'Malformed control frame' };

	let signInput = sprintf('%s|%s|%d|%s|%s',
		frame.mesh_id,
		frame.cmd,
		int(frame.ts ?? 0),
		'' + (frame.nonce ?? ''),
		frame.data_json
	);

	if (!verify_packet(meshKey, signInput, frame.sig))
		return { ok: false, error: 'HMAC signature verification failed' };

	let data = {};
	try {
		data = json(frame.data_json);
	} catch (e) {
		return { ok: false, error: 'Invalid data_json' };
	}

	return {
		ok: true,
		cmd: frame.cmd,
		data: data
	};
};

export function tcpRequest(ip, port, meshId, meshKey, cmd, data, timeoutMs) {
	if (!ip || ip == '')
		return { ok: false, error: 'Missing target IP' };

	let tmo = timeoutMs ?? 2500;
	let s = sock.create(sock.AF_INET, sock.SOCK_STREAM | sock.SOCK_NONBLOCK);
	if (!s)
		return { ok: false, error: 'Socket creation failed' };

	let ok = s.connect({ address: ip, port: int(port) });
	if (!ok) {
		let p = sock.poll(tmo, [ s, sock.POLLOUT ]);
		if (!p || length(p) == 0) {
			s.close();
			return { ok: false, error: 'Connection timed out' };
		}
		let err = s.getopt(sock.SOL_SOCKET, sock.SO_ERROR);
		if (err != 0) {
			s.close();
			return { ok: false, error: 'Connect failed (errno ' + err + ')' };
		}
	}

	let frame = makeSignedControlFrame(meshId, meshKey, cmd, data);
	let sent = s.send(frame, 0);
	if (sent == null || sent <= 0) {
		s.close();
		return { ok: false, error: 'Send failed' };
	}

	let buf = '';
	let deadline = time() + int((tmo + 999) / 1000) + 1;
	while (length(buf) < 65536) {
		let p = sock.poll(tmo, [ s, sock.POLLIN ]);
		if (!p || length(p) == 0)
			break;
		let chunk = s.recv(4096, 0);
		if (!chunk || length(chunk) == 0)
			break;
		buf += chunk;
		if (index(buf, '\n') >= 0 || time() > deadline)
			break;
	}
	s.close();

	if (length(buf) == 0)
		return { ok: false, error: 'Empty response from node' };

	let line = split(buf, '\n')[0];
	try {
		return json(line);
	} catch (e) {
		return { ok: false, error: 'Invalid JSON response' };
	}
};
