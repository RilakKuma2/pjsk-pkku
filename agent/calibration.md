# 일본판 1번 글꼴 51자 실측

프로젝트 루트 또는 배포본의 작업용 사본 `agent/`에서 실행한다. CLI는 실행할 때 `local/calibration/jp1/atlas.json`을 읽는다. 측정 자료는 개인 작업 폴더에만 둔다. 사용 권한과 게임 이용 조건을 먼저 확인한다.

## 보정 기준

- 일본판 7.2.0의 1920×1080·240dpi 실측은 기본으로 `reference`를 쓴다. 개인 캡처에서 얻은 획을 원본 렌더러의 75pt 배치 영역에 맞춘 뒤 크기, 기울임, 회전을 적용한다. 글자별 위치·굽힘·가장자리 보정값만으로는 문자가 그려지지 않는다. 기존 실측 파일을 그대로 사용해도 된다.
- 게임 화면에 보이는 얇은 원처럼 원본 렌더러와 다른 획은 `PKKU_MEASURED_MODE=capture node cli.mjs help`로 보정 전 결과를 사용할 수 있다. 다른 게임 버전은 자동으로 이 모드를 쓴다. CLI의 `help`에서 `measuredMode`를 확인한다.
- `npm run measure:compare`는 일본판 7.2.0의 실측 보정 전후에 실측 문자별 9각도의 겹침, 회전 중심, 긴 획의 방향, CLI가 생성한 태그와 레이어 좌표를 대조한다. `PKKU_MEASURED_MODE=capture npm run measure:compare`는 보정 전 결과를 별도 `comparison-capture.md`와 JSON에 쓴다. 두 비교 모두 저장된 자료만 사용한다.

## 앱플레이어 설치와 연결

**새 도안을 그릴 환경에서는 일본판 1번 폰트 51자 실측이 필수다.** 다만 **초기 1회만 진행하면 이후에는 앱플레이어가 필요 없다.** AI는 시작할 때 이 점을 사용자에게 먼저 안내한다. `local/calibration/jp1/atlas.json`이 없으면 아래 순서대로 반드시 진행한다. 이미 실측 자료가 준비돼 있거나 기존 도안 링크만 볼 때만 생략한다. AI는 현재 운영체제와 설치 상태부터 확인하고 해당되는 항목만 한 단계씩 안내한다.

1. **컴퓨터 도구 점검 및 앱플레이어 설치 확인**. 먼저 [도구 설치와 확인](setup.md)에 따라 Node.js, 프로젝트 의존성, JDK 17, Android SDK(`platform-tools`, `platforms;android-33`, `build-tools;35.0.0` · Android Studio 설치 안 함)를 준비한다. AI가 명령마다 새 쉘을 여는 경우 측정 명령 실행 시 `JAVA_HOME`, `ANDROID_HOME`, `PATH`를 같은 명령에 함께 지정해 실행한다. 이어서 AI가 아래 경로로 앱플레이어 설치 여부를 먼저 확인한다(`프세카매크로`와 동일한 탐색 순서):
   - **macOS (Apple Silicon)**: `/Applications/BlueStacks.app` 또는 `~/Applications/BlueStacks.app`
   - **Windows**:
     - **MuMu 플레이어 12**: Uninstall 레지스트리(`MuMuPlayerGlobal`, `MuMuPlayer`, `MuMuPlayer-12.0`, `MuMuPlayerGlobal-12.0`) · 실행 프로세스(`MuMuNxMain`, `MuMuPlayer`, `MuMuManager`) · 각 드라이브 `Program Files\Netease\MuMuPlayer`, `MuMuPlayerGlobal-12.0`, `MuMuPlayer-12.0` 아래 `nx_main\MuMuManager.exe` 또는 `shell\MuMuManager.exe`
     - **LD플레이어 9**: `HKCU\Software\XuanZhi\LDPlayer9`(`InstallDir`) · `dnplayer.exe` · 각 드라이브 `LDPlayer\LDPlayer9`, `LDPlayer9`, `Program Files\LDPlayer\LDPlayer9`의 `ldconsole.exe`
     - **BlueStacks 5**: `HKLM\SOFTWARE\BlueStacks_nxt`(`InstallDir`, `UserDefinedDir`) · `Program Files\BlueStacks_nxt\HD-Player.exe`
     - **MEmu**: `Program Files\Microvirt\MEmu\memuc.exe`, `Microvirt\MEmu\memuc.exe`
     - **Nox**: `Program Files\Nox\bin\NoxConsole.exe`, `Program Files (x86)\Nox\bin\NoxConsole.exe`
   - **지원 앱플레이어가 하나도 깔려 있지 않으면** 운영체제에 맞는 링크 하나만 보여 주고 설치 완료를 기다린다:
     - **Windows**: [MuMu 플레이어 12 다운로드](https://www.mumuplayer.com/kr/download/)
     - **macOS (Apple Silicon)**: [BlueStacks Air 다운로드](https://www.bluestacks.com/mac)
   - 이미 지원 앱플레이어가 깔려 있으면 새로 설치하지 않고 그대로 사용한다.
2. **인스턴스 준비 · 해상도(`1920×1080`, `240dpi`) · ADB 활성화 · 부팅 및 연결 (AI 자동 처리)**. 사용자가 앱플레이어를 설치(또는 기존 플레이어 확인)하면 AI가 아래 방식으로 인스턴스 생성·설정·실행·ADB 연결까지 알아서 진행한다.
   - **Windows · MuMu 플레이어 12 (`MuMuManager.exe`)**:
     - `MuMuManager.exe info -v all`로 기존 인스턴스를 확인한다. 인스턴스가 없거나 실측용 별도 인스턴스가 필요하면 `MuMuManager.exe create -n 1` 후 반환된 `<index>`로 `MuMuManager.exe rename -v <index> -n pkku`를 실행해 만든다.
     - 해상도·DPI가 `1920×1080 / 240dpi`와 다르고 실행 중이면 `MuMuManager.exe control -v <index> shutdown`으로 먼저 끈 뒤 아래 명령으로 설정한다:
       ```powershell
       MuMuManager.exe setting -v <index> -k resolution_mode -val custom -k resolution_width.custom -val 1920 -k resolution_height.custom -val 1080 -k resolution_dpi.custom -val 240 -k resolution_width -val 1920 -k resolution_height -val 1080 -k resolution_dpi -val 240
       ```
     - `MuMuManager.exe control -v <index> launch`로 실행한 뒤 `info -v all`의 `adb_host_ip:adb_port`(기본 `127.0.0.1:(16384 + 32 * index)`)로 `adb connect`하고 `getprop sys.boot_completed`가 `1`이 될 때까지 기다린다.
   - **macOS · BlueStacks Air (`/Users/Shared/Library/Application Support/BlueStacks/bluestacks.conf`)**:
     - `bluestacks.conf`의 `bst.instance.<id>.display_name`과 `status.adb_port`(또는 `adb_port`)로 인스턴스와 포트를 읽는다. BlueStacks는 CLI 인스턴스 생성을 지원하지 않으므로 기본 인스턴스를 그대로 사용하고, 별도 인스턴스가 꼭 필요할 때만 멀티 인스턴스 매니저에서 생성하도록 안내한다.
     - 다른 BlueStacks 창이 모두 꺼진 상태라면 AI가 `bluestacks.conf`에 `bst.instance.<id>.fb_width="1920"`, `bst.instance.<id>.fb_height="1080"`, `bst.instance.<id>.dpi="240"`, `bst.instance.<id>.custom_resolution_selected="1"`, `bst.enable_adb_access="1"`을 직접 적용한 뒤 `open -n -a /Applications/BlueStacks.app --args --instance <id>`로 실행한다(이미 실행 중이고 단독 창이면 종료 후 적용하거나 ADB가 켜져 있을 때 `--configure-air <id>` 사용).
     - 부팅 후 `adb connect 127.0.0.1:<포트>`로 연결하고 `getprop sys.boot_completed`가 `1`인지 확인한다.
   - **Windows · 이미 설치된 다른 플레이어 (LD플레이어 9 · BlueStacks 5 · MEmu · Nox)**:
     - **LD플레이어 9**: `ldconsole.exe add --name pkku`(필요 시), 꺼진 상태에서 `leidian<index>.config`에 `1920×1080`·`240dpi`·`adbDebug: 1` 적용 후 `ldconsole.exe launch --index <index>` (`emulator-(5554 + 2 * index)`).
     - **BlueStacks 5**: 모든 BlueStacks가 꺼진 상태에서 `bluestacks.conf`에 `fb_width="1920"`, `fb_height="1080"`, `dpi="240"`, `bst.enable_adb_access="1"` 적용 후 `HD-Player.exe --instance <id>` 실행 (`127.0.0.1:<포트>`).
     - **MEmu**: `memuc.exe create 96`(필요 시), `memuc.exe setconfigex -i <index> custom_resolution 1920 1080 240`, `memuc.exe start -i <index>` (`127.0.0.1:(21503 + 10 * index)`).
     - **Nox**: `NoxConsole.exe add -name:<name> -systemtype:12`(필요 시), `NoxConsole.exe modify -index:<index> -resolution:1920,1080,240`, `NoxConsole.exe launch -index:<index>` (`127.0.0.1:62001` 또는 `62024 + index`).
   - 연결 확인 시 `adb devices -l`에서 상태가 `device`인지 점검하고, `offline`이면 `adb disconnect` 후 재연결, `unauthorized`이면 기기에서 디버깅 승인, 여러 대면 대상이 확실할 때만 진행한다.
3. **일본판 게임 설치 (셐 다운페이지 자동 열기 → 사용자 다운로드 → AI 자동 설치) 및 튜토리얼**. 부팅·ADB 연결 직후 먼저 `adb -s <기기> shell pm path com.sega.pjsekai`로 확인해 이미 `package:`가 나오면 이 단계를 건너뛴다. **Google Play는 사용하지 않는다.** AI가 아래 명령으로 **앱플레이어 안의 브라우저에서 APKPure 일본판 페이지를 바로 열어 준다**.
   ```sh
   adb -s <기기> shell am start -a android.intent.action.VIEW -d "https://apkpure.com/kr/hatsune-miku-colorful-stage-2024-japan/com.sega.pjsekai"
   ```
   직접 XAPK 주소(`https://d.apkpure.com/b/XAPK/com.sega.pjsekai?version=latest`)나 대안 QooApp APK(`https://d.qoo-apk.com/QooApp.apk`)도 같은 방식으로 앱플레이어에서 열 수 있다. **사용자는 앱플레이어 브라우저에서 확인 화면·다운로드 버튼만 눌러 내려받는다.** 다운로드가 끝나면 AI가 알아서 설치까지 완료한다.
   1. `adb -s <기기> shell ls -lt /sdcard/Download/`로 새로 받은 `.xapk` 또는 `.apk` 파일과 다운로드 완료(파일 크기 변동 없음) 여부를 확인한 뒤, `local/tmp-apk/` 등 로컬 임시 폴더로 `adb -s <기기> pull "/sdcard/Download/<파일명>"`한다.
   2. `.apk`면 `adb -s <기기> install -r -g <파일>`로 설치한다.
   3. `.xapk`면 ZIP 압축을 풀어 `manifest.json`의 `package_name`이 `com.sega.pjsekai`인지 확인하고, `adb -s <기기> shell getprop ro.product.cpu.abilist`로 기기 ABI에 맞는 split APK와 공통 APK만 골라 `adb -s <기기> install-multiple -r -g ...`로 설치한다. `expansions`(OBB)가 있으면 `adb -s <기기> shell mkdir -p /sdcard/Android/obb/com.sega.pjsekai` 후 `/sdcard/<install_path>`로 `adb push`한다.
   4. `adb -s <기기> shell pm path com.sega.pjsekai`에 `package:`가 나오는지 확인하고 로컬 임시 폴더를 정리한다. 필요하면 `adb -s <기기> shell monkey -p com.sega.pjsekai -c android.intent.category.LAUNCHER 1`로 게임을 실행해 준다.
   - 사용자는 약관 동의와 추가 데이터 다운로드를 마친 뒤, **새 계정으로 튜토리얼을 손으로 직접 넘겨** 홈 화면에서 커스텀 프로필 편집 메뉴가 열리는지 확인한다.
4. **표시 검사**. 아래 예시의 주소는 앞 단계에서 확인한 실제 기기 번호로 바꾼다. `1920×1080 / 240dpi, JP, PNG OK`가 나오면 측정을 준비한다. 화면 크기 오류는 창 확대 비율 대신 플레이어의 내부 해상도와 DPI를 확인한다.

```sh
npm run measure -- display --serial 127.0.0.1:5585
```

앱플레이어마다 입력창 동작이 다를 수 있으므로 첫 시도에는 아래의 한 글자 측정(`--until 1`)을 권장한다.

BlueStacks Air에서 자동으로 해상도를 바꾸는 선택지도 있다. 지정한 인스턴스가 종료·재시작되므로 사용자가 변경을 원할 때 작업을 저장하고 다른 창을 닫은 뒤 사용한다. 주소와 인스턴스 ID는 예시다.

```sh
npm run measure -- display --serial 127.0.0.1:5585 --configure-air Tiramisu64_3
```

영문 `U`의 7.2.0 보정은 56번 캡처의 이동 폭 0.77488em을 0.774em에 맞추고 획과 기울임·회전 중심을 조정한다. 두 시뮬레이터에서 크기 125로 9개 각도를 비교한 결과, 평균 마스크 겹침률(IoU)은 보정 전 89.36%에서 보정 후 99.13%로 개선됐다.

같은 56번 입력을 실제 게임 캡처와 비교하면 기본 보정 모드는 89.99%, 캡처 모드는 99.30% 겹쳤다. 측정에 쓴 문구 하나로 비교한 결과라 다른 도안의 정확도와는 차이가 날 수 있다. 게임 화면을 우선해 그리려면 CLI 실행 전에 macOS·Linux는 `export PKKU_MEASURED_MODE=capture`, PowerShell은 `$env:PKKU_MEASURED_MODE='capture'`로 설정한다. 다시 측정하거나 폰트 파일을 준비할 필요는 없다.

## 기존 50자에 U만 추가하기

기존 50자 자료로도 해당 문자만 쓰는 도안을 계속 만들 수 있다. 먼저 `node cli.mjs help '{"checkText":"U"}'`로 영문 대문자 `U`가 누락됐는지 확인한다. 전각 `Ｕ`와는 다른 문자다.

기존 `local/calibration/jp1/`에 `session.json`과 01~50번 PNG가 남아 있고 기기 번호·게임 버전·해상도·DPI가 같으면 아래 측정 절차대로 흰 빈 편집창을 준비한다. 51~55번 검증 이미지는 유지하고 56번만 찍는다. 아래 기기 번호는 실제 연결값으로 바꾼다.

```sh
npm run measure -- --serial 127.0.0.1:5585 --start 56 --until 56
npm run fonts
node cli.mjs help '{"checkText":"U"}'
```

원본 캡처가 없다면 아래 전체 측정을 진행한다. 기기나 버전이 바뀌었다면 기존 측정 폴더를 백업해 다른 경로로 옮긴 뒤 시작한다.

## 측정

1. **새 도안 세팅의 필수 단계다.** 사용자가 일본판에서 **흰 배경의 별도 빈 커스텀 프로필**을 열고 레이어 표시를 OFF로 둔 것을 확인한 뒤 진행한다. 되돌리기 기록이 필요한 페이지는 사용하지 않는다.
2. 빈 편집창이 준비되면 AI가 대상 기기 번호를 다시 확인하고 아래 명령을 실행한다. 1~50번은 기본 글자 두 개, 기울임, 90도 회전을 한 장에 넣는다. 51~55번은 별도 검증 문구이고 56번은 같은 방식으로 찍는 영문 대문자 `U`다. 화면을 만지지 않는다.
3. 스크립트가 새 문자를 한 장 추가하고 선택을 해제해 실제 보드 1600×712를 PNG로 캡처한다. 한 번 되돌려 백지 복귀를 확인한 뒤 다음 입력으로 넘어간다. 게임 저장은 누르지 않는다.

```sh
npm run measure -- --serial 127.0.0.1:5585
npm run fonts
npm run measure:compare
```

완료 후 AI는 `npm run fonts`에서 **1번 인게임 실측 51자**를 확인한다. CLI에서 `help`에 `{"checkText":"●♦⌒ノしU"}`를 보내 1번의 `missing`이 비었는지 확인한다. 사용자에게 결과와 남은 제약, **이제 앱플레이어 없이 계속 도안을 만들 수 있음**을 알리고, 컨텍스트가 깔끔하도록 **새 채팅을 열고 6.3 Astra 등 대형 모델로 전환**해 도안 그리기를 시작하는 것을 권장한다.

- 한 글자만 시험하려면 `--until 1`을 붙인다. 중단 시 `local/calibration/jp1/interrupted.png`를 보고 측정 레이어만 되돌려 빈 화면으로 복구한다. 같은 명령을 다시 실행하면 정상 캡처는 건너뛴다. 11번만 다시 찍으려면 `--start 11 --until 11 --redo`를 쓰고 `npm run measure:fit`을 실행한다.
- 기기·게임 버전·조건이 달라지면 새 `--out` 폴더를 쓴다. 다른 폴더를 비교하려면 `PKKU_CAPTURE_DIR`로 지정한다. CLI는 실행할 때마다 기본 폴더의 최신 자료를 읽는다. 선택형 MCP 서버가 이미 실행 중일 때만 서버를 다시 시작한다.
- `npm run measure:fit`은 저장된 PNG를 다시 분석한다. 해당 세션의 모든 문자가 검사에 통과할 때만 거리 필드와 글자 배치값을 교체한다. 75pt 기준선 등은 일본판 공통 설정이며, 같은 글자 두 개 사이에서 이동 폭을 측정한다. `U`는 전각보다 좁으므로 같은 글자 두 개의 간격에서 자간을 빼고, 보정 모드에서는 7.2.0 기준 폭에 맞춘다. 폰트 전체나 임의의 문자 쌍에 대한 커닝 표를 만들지는 않는다.
- `npm run measure:compare -- 도안.json`은 인게임 입력 없이 `comparison.json`을 만든다. 측정 입력과 별도 검증 문구의 결과는 `comparison.md`에서도 확인한다. 게임의 측정 문구와 검증 문구를 각각 캡처에 대조한다. 보정 전후 비교는 변형 차이를 보여 준다. `help`의 `checkText`로 지원 여부를 확인한다.
