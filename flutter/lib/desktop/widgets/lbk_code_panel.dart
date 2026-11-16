// LBKReMote: the customer enters the number the agent read out, and the program registers
// itself with the portal. The customer never sees an ID or password.
import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:math';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_hbb/common.dart';
import 'package:flutter_hbb/models/platform_model.dart';
import 'package:get/get.dart';
import 'package:http/http.dart' as http;

/// How long the program waits for the agent to connect after the number is accepted.
const _connectDeadline = Duration(minutes: 10);

/// How long the program stays after the last agent disconnects, for reconnects.
const _idleAfterDisconnect = Duration(minutes: 30);

const _pollEvery = Duration(seconds: 5);
const _requestTimeout = Duration(seconds: 10);

enum _Stage { enterCode, registering, waiting, connected }

/// A password nobody knows, used to overwrite the real one.
String _randomPassword() {
  const alphabet =
      'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-';
  final rng = Random.secure();
  return List.generate(40, (_) => alphabet[rng.nextInt(alphabet.length)]).join();
}

/// Replaces the session password so it stops working, e.g. at startup after a crash.
Future<void> lbkWipePassword() async {
  await bind.mainSetPermanentPasswordWithResult(password: _randomPassword());
}

class LbkCodePanel extends StatefulWidget {
  const LbkCodePanel({Key? key}) : super(key: key);

  @override
  State<LbkCodePanel> createState() => _LbkCodePanelState();
}

class _LbkCodePanelState extends State<LbkCodePanel> {
  final _controller = TextEditingController();
  _Stage _stage = _Stage.enterCode;
  String? _error;
  String? _sessionKey;
  Timer? _poll;
  DateTime? _acceptedAt;
  DateTime? _lastSeenConnected;
  bool _everConnected = false;
  bool _finishing = false;

  String get _portal => bind.mainGetHardOption(key: 'lbk-portal-url');

  @override
  void initState() {
    super.initState();
    // A previous run may have died without wiping its password.
    lbkWipePassword();
  }

  @override
  void dispose() {
    _poll?.cancel();
    _controller.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    final code = _controller.text.replaceAll(RegExp(r'\s|-'), '');
    if (!RegExp(r'^[0-9]{6}$').hasMatch(code)) {
      setState(() => _error = '상담원이 알려 준 6자리 숫자를 입력하세요.');
      return;
    }
    final id = await bind.mainGetMyId();
    if (id.isEmpty) {
      setState(() => _error = '서버에 연결하는 중입니다. 잠시 후 다시 눌러 주세요.');
      return;
    }
    setState(() {
      _stage = _Stage.registering;
      _error = null;
    });
    final password = _randomPassword();
    final ok = await bind.mainSetPermanentPasswordWithResult(password: password);
    if (!ok) {
      setState(() {
        _stage = _Stage.enterCode;
        _error = '준비하지 못했습니다. 프로그램을 다시 실행해 주세요.';
      });
      return;
    }
    try {
      final res = await http
          .post(Uri.parse('$_portal/api/sessions/claim'),
              headers: {'content-type': 'application/json'},
              body: jsonEncode({
                'code': code,
                'rustdeskId': id,
                'password': password,
                'pcName': Platform.localHostname,
                'os': Platform.operatingSystem,
              }))
          .timeout(_requestTimeout);
      if (res.statusCode == 200) {
        _sessionKey = jsonDecode(res.body)['sessionKey'] as String;
        _acceptedAt = DateTime.now();
        setState(() => _stage = _Stage.waiting);
        _poll = Timer.periodic(_pollEvery, (_) => _tick());
        return;
      }
      await lbkWipePassword();
      setState(() {
        _stage = _Stage.enterCode;
        _error = switch (res.statusCode) {
          404 => '번호가 맞지 않거나 시간이 지났습니다. 상담원에게 번호를 다시 받아 주세요.',
          409 => '이미 사용된 번호입니다. 상담원에게 알려 주세요.',
          429 => '시도가 너무 많습니다. 잠시 후 다시 해 주세요.',
          _ => '연결하지 못했습니다. 잠시 후 다시 시도해 주세요.',
        };
      });
    } catch (_) {
      await lbkWipePassword();
      setState(() {
        _stage = _Stage.enterCode;
        _error = '인터넷 연결을 확인한 뒤 다시 시도해 주세요.';
      });
    }
  }

  bool get _agentConnected =>
      gFFI.serverModel.clients.any((c) => c.authorized && !c.disconnected);

  Future<void> _tick() async {
    if (_finishing) return;
    final now = DateTime.now();
    final connected = _agentConnected;
    if (connected) {
      _everConnected = true;
      _lastSeenConnected = now;
      if (_stage != _Stage.connected) setState(() => _stage = _Stage.connected);
    } else if (_stage == _Stage.connected) {
      setState(() => _stage = _Stage.waiting);
    }
    if (!_everConnected && now.difference(_acceptedAt!) > _connectDeadline) {
      return _finish();
    }
    if (_everConnected && !connected && now.difference(_lastSeenConnected!) > _idleAfterDisconnect) {
      return _finish();
    }
    try {
      final res = await http.get(Uri.parse('$_portal/api/session'),
          headers: {'authorization': 'Bearer $_sessionKey'}).timeout(_requestTimeout);
      if (res.statusCode == 404 ||
          (res.statusCode == 200 && jsonDecode(res.body)['status'] == 'ended')) {
        return _finish(report: false);
      }
    } catch (_) {
      // The portal being briefly unreachable does not end the session.
    }
  }

  /// Wipes the password, tells the portal, and quits. Used for every way a session ends.
  Future<void> _finish({bool report = true}) async {
    if (_finishing) return;
    _finishing = true;
    _poll?.cancel();
    await lbkWipePassword();
    if (report && _sessionKey != null) {
      try {
        await http.post(Uri.parse('$_portal/api/session/ended'),
            headers: {'authorization': 'Bearer $_sessionKey'}).timeout(_requestTimeout);
      } catch (_) {}
    }
    exit(0);
  }

  @override
  Widget build(BuildContext context) {
    final title = Theme.of(context).textTheme.titleMedium;
    switch (_stage) {
      case _Stage.enterCode:
      case _Stage.registering:
        final busy = _stage == _Stage.registering;
        return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text('상담원이 알려 준 접속번호 6자리를 입력하세요.', style: title),
          const SizedBox(height: 12),
          TextField(
            controller: _controller,
            enabled: !busy,
            autofocus: true,
            keyboardType: TextInputType.number,
            inputFormatters: [FilteringTextInputFormatter.allow(RegExp(r'[0-9 -]')), LengthLimitingTextInputFormatter(9)],
            style: const TextStyle(fontSize: 28, letterSpacing: 6),
            textAlign: TextAlign.center,
            decoration: const InputDecoration(hintText: '000000'),
            onSubmitted: (_) => busy ? null : _submit(),
          ),
          if (_error != null)
            Padding(
                padding: const EdgeInsets.only(top: 8),
                child: Text(_error!, style: const TextStyle(color: Colors.red))),
          const SizedBox(height: 12),
          SizedBox(
            width: double.infinity,
            child: ElevatedButton(
                onPressed: busy ? null : _submit,
                child: Text(busy ? '연결하는 중...' : '연결')),
          ),
          const SizedBox(height: 16),
          const Text('모르는 사람이 시켜서 이 프로그램을 실행했다면 창을 닫아 주세요.',
              style: TextStyle(fontSize: 12)),
        ]).marginAll(16);
      case _Stage.waiting:
      case _Stage.connected:
        final on = _stage == _Stage.connected;
        return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(on ? '상담원이 화면을 보고 있습니다.' : '상담원 연결을 기다리는 중입니다.', style: title),
          const SizedBox(height: 8),
          Text(on ? '상담을 끝내려면 아래 버튼을 누르세요.' : '잠시만 기다려 주세요.'),
          const SizedBox(height: 16),
          SizedBox(
            width: double.infinity,
            child: ElevatedButton(
              style: ElevatedButton.styleFrom(backgroundColor: Colors.red),
              onPressed: () => _finish(),
              child: Text(on ? '연결 끊기' : '취소'),
            ),
          ),
        ]).marginAll(16);
    }
  }
}
