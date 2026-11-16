# LBKReMote 고객용 원격지원 프로그램

[RustDesk](https://github.com/rustdesk/rustdesk) 1.5.3을 고친 고객용 원격지원 프로그램입니다. 상담원이 알려 준 6자리 번호를 입력하면, 그 상담원만 이 PC에 접속할 수 있습니다.

- 라이선스: AGPL-3.0 (`LICENSE`). 원본과 수정 내역은 `NOTICE`를 봅니다.
- 설정: `lbk/custom-config.json` (서버 주소, 공개키, 포털 주소)
- 빌드: GitHub Actions `Build LBKReMote client`. 결과물은 `lbk-test` 사전 릴리스에 붙습니다.

## Source code

This is a modified version of RustDesk 1.5.3, licensed under AGPL-3.0. The full source for
every build is this repository; see `NOTICE` for what changed.
