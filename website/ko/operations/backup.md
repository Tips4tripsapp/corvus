---
description: "Corvus 백업과 복원: ./data에 무엇이 있는지, secrets 폴더가 왜 중요한지, 백업을 내려받고 복원하는 방법."
---

# 백업과 복원

Corvus에 필요한 모든 것은 `./data`에 있습니다. **가장 중요한 것은 `secrets/`입니다.** 데이터베이스
안의 MFA 비밀 값과 DNS 토큰을 복호화하는 키가 여기에 들어 있습니다.

## 백업 내려받기

**데이터 보관 → 백업 및 복원**을 열고 **백업 다운로드**를 누릅니다(브라우저로 로그인한 관리자만
가능하며, API 토큰으로는 백업을 내려받을 수 없습니다).
세션이 만료되면 콘솔에 로그인 화면이 표시됩니다. 백업 엔드포인트가 다른 HTTP 오류 응답을
반환하면 콘솔에 오류 메시지가 표시됩니다.

![백업 및 복원](../img/backup.png){ .shot }

`corvus-backup-<version>-<time>.tar.gz` 파일에는 다음이 들어 있습니다.

- `corvus.db`: Corvus가 계속 동작하는 동안 만든, 일관성 있는 설정 데이터베이스 사본
- `secrets/`, `certs/`, `rules/`
- `manifest.json`: 버전 정보와 모든 파일의 SHA-256 체크섬

다음은 다시 생성되거나 다시 내려받으므로 포함되지 않습니다: 생성된 설정 버전, 트래픽 기록, 요청
로그, 국가 DB, [URL에서 가져온 IP 목록](../security/ip-lists.md#large-blocklists)의 항목. 복원 후
해당 목록은 다시 내려받을 때까지(보통 1분 안에 자동으로) 비어 있습니다.

!!! danger "백업에는 개인 키가 들어 있습니다"
    인증서 개인 키와 데이터 키가 포함됩니다. 암호화된 곳에, 접근을 제한해 보관하세요. 모든
    다운로드는 감사 로그에 기록됩니다.

PostgreSQL(`CORVUS_DB_URL`)을 쓰면 압축 파일에 데이터베이스가 들어가지 않습니다. 데이터베이스는
`pg_dump`로 백업하고, 덤프 파일을 압축 파일과 함께 보관하세요.

## 콘솔에서 복원

1. **백업에서 복원 → 백업 파일 선택 → 업로드 후 검사**(최대 200 MB). 압축 파일을 검증(체크섬,
   경로, 데이터베이스 종류)하고 요약을 보여 줍니다.
2. **다음 재시작 때 복원**을 누르면 복원 대기 상태가 됩니다. 아직은 아무것도 바뀌지 않습니다.
3. 컨테이너를 재시작합니다.

    ```bash
    docker compose restart
    ```

시작할 때 Corvus는 현재 파일을 `./data/restore-backup-<time>/`으로 옮기고 그 자리에 백업 내용을
넣습니다. 되돌리려면 컨테이너를 멈추고 그 파일들을 다시 옮기면 됩니다. 대기 중인 파일이 검사를
통과하지 못하면 현재 상태를 유지하고, 파일은 `./data/restore-failed-<time>/`으로 옮깁니다
(`docker compose logs` 참고).

## 직접 복원 { #restore-by-hand }

압축 파일의 구조는 데이터 디렉터리의 구조와 같습니다. 새 서버에서 처음 시작하기 전에 다음을
실행합니다.

```bash
mkdir data && tar -xzf corvus-backup-….tar.gz -C data
docker compose up -d
```

## 새 서버로 옮기기 { #move-to-a-new-server }

위 절차는 데이터를 복원합니다. 서버를 완전히 옮기려면 데이터 밖에 있는 것도 챙겨야 합니다.

1. **`docker-compose.yml`과 환경 변수를 복사합니다.** 백업에는 둘 다 들어 있지 않습니다.
   `CORVUS_ADMIN_HOSTS`, `CORVUS_DB_URL`, `PUID`/`PGID`, 공개한
   [스트림 포트](../proxy/streams.md#publish-the-port), Corvus가 전달하는 서비스의 네트워크를
   확인하세요([환경 변수](../reference/configuration.md) 참고).
2. **같은 Corvus 이미지나 더 새로운 이미지를 씁니다.** 데이터베이스 마이그레이션은 앞으로만
   진행되므로, 새 버전이 변경한 데이터베이스를 이전 이미지는 읽을 수 없습니다
   ([업그레이드](../getting-started/upgrade.md#go-back-to-the-previous-version) 참고).
3. **처음 시작하기 전에 빈 `./data`에 백업을 풉니다.** 방법은 [직접 복원](#restore-by-hand)과
   같습니다. 기본 compose 파일을 쓰면 컨테이너가 시작할 때 `./data`의 소유자를 맞춥니다
   (`PUID`/`PGID`). [강화 compose 파일](../reference/hardened.md)(`user: "10001:10001"`)을 쓰면
   그렇게 하지 않으므로 직접 바꾸세요: `sudo chown -R 10001:10001 data`.
4. **PostgreSQL을 쓰면 `pg_dump`도 복원합니다.** 압축 파일에는 데이터베이스가 들어 있지 않고,
   콘솔은 다른 데이터베이스 엔진으로 만든 백업을 거부합니다.
5. **모든 전달 대상이 새 서버에 있는지 확인합니다.** 컨테이너는 Corvus와 공유하는 네트워크에,
   Docker 호스트의 서비스는 `127.0.0.1`로 접속할 수 있게, 다른 머신은 새 주소에서 접속할 수 있게
   해야 합니다([전달 대상 예시](../proxy/proxy-hosts.md#forward-targets) 참고).
6. **DNS 레코드와 공유기 포트 포워딩을 바꾼 다음, 이전 서버를 멈춥니다.** 인증서는 백업에 들어
   있으므로 다시 발급할 필요가 없습니다. 두 서버가 함께 동작하는 동안에는 둘 다 같은 인증서를
   갱신하므로 [Let's Encrypt 한도](../reference/troubleshooting.md#acme-rate-limited)에 포함됩니다.

트래픽 기록, 요청 로그, URL에서 가져온 IP 목록의 항목은 비어 있는 상태로 시작합니다(목록은 보통
1분 안에 다시 내려받습니다). 기록을 유지하려면 이전 서버에서 Corvus를 멈추고, 압축 파일 대신
`./data` 폴더 전체를 복사하세요.

새 네트워크에서 내 주소가 *네트워크* 페이지의 **관리 콘솔 접근 허용 네트워크**에 들어 있지 않으면
`CORVUS_ADMIN_ALLOW_ANY=1`로 컨테이너를 한 번 시작해 목록을 고친 다음, 변수를 다시 지우세요.
