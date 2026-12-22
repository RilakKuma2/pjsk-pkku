# 프꾸 도구 설치와 확인

AI는 운영체제, 작업 폴더, 설치된 버전을 먼저 확인한다. 사용자가 설치를 요청했다면 필요한 항목만 설치하고 결과를 검사한다. 관리자 승인이나 설치 창에서 직접 할 일이 생기면 지금 누를 메뉴와 다음에 확인할 화면을 안내한다. 기존 도구를 삭제하거나 버전을 낮추지 않는다.

| 하려는 일 | 필요한 도구와 실행 위치 |
| --- | --- |
| 받은 웹 링크로 도안 보기 | 휴대폰이나 PC 브라우저만 사용한다. |
| 저장소 내려받기 | `git` 또는 GitHub ZIP 다운로드(브라우저·`curl`·PowerShell). |
| 배포본의 도안 모음 열기 | Node.js 22.12 이상과 npm. `web/`과 `agent/`가 보이는 배포본 루트에서 `npm start`를 실행한다. |
| CLI로 그리기·도안 등록 | 배포본의 `agent/`에서 Node.js와 프로젝트 의존성을 준비한다. 개발 소스에서는 `pjsk_pkku/`가 작업 폴더다. |
| 저장된 캡처 재분석 | 위와 같은 작업 폴더에서 `npm run measure:fit`을 실행한다. |
| 일본판 글꼴 51자 실측 (새 도안 필수) | CLI 도구에 더해 JDK 17, Android SDK, ADB와 앱플레이어가 필요하다. |

## 1. 설치 상태 확인

현재 작업에 해당하는 명령만 실행한다. macOS는 터미널, Windows는 PowerShell 기준이다. Windows에서 npm 스크립트 실행이 막히면 아래 `npm`을 `npm.cmd`로 바꾼다.

```sh
git --version
node -v
npm -v
javac -version
adb version
```

설치된 도구를 못 찾으면 macOS에서 `command -v node`, Windows에서 `Get-Command node`처럼 실제 경로를 확인한다.

## 2. 저장소 내려받기와 빠진 프로그램 설치

아직 저장소 폴더가 없다면 `git clone https://github.com/RilakKuma2/pjsk-pkku.git`으로 내려받는다. `git`이 없거나 `git clone`이 실패하면 `git`을 설치하거나 GitHub ZIP(`https://github.com/RilakKuma2/pjsk-pkku/archive/refs/heads/main.zip`)을 내려받아 압축을 푼다.

**macOS · ZIP 대체**

```sh
curl -L -o pjsk-pkku.zip https://github.com/RilakKuma2/pjsk-pkku/archive/refs/heads/main.zip
unzip pjsk-pkku.zip
```

**Windows PowerShell · ZIP 대체**

```powershell
Invoke-WebRequest -Uri https://github.com/RilakKuma2/pjsk-pkku/archive/refs/heads/main.zip -OutFile pjsk-pkku.zip
Expand-Archive -Path pjsk-pkku.zip -DestinationPath .
```

[Node.js LTS](https://nodejs.org/en/download), [Temurin JDK 17](https://adoptium.net/temurin/releases/?version=17)에서 운영체제와 CPU에 맞는 설치 파일을 받을 수 있다. 설치 후 새 터미널에서 버전을 다시 확인한다. 패키지 관리자가 이미 있으면 다음 표에서 필요한 행만 실행해도 된다.

| 프로그램 | macOS · Homebrew | Windows · [WinGet](https://learn.microsoft.com/en-us/windows/package-manager/winget/install) |
| --- | --- | --- |
| Git (선택, ZIP 대체 가능) | `brew install git` | `winget install --id Git.Git --exact` |
| Node.js와 npm | [`brew install node@24`](https://formulae.brew.sh/formula/node@24) | `winget install --id OpenJS.NodeJS.LTS --exact` |
| JDK | [`brew install --cask temurin@17`](https://formulae.brew.sh/cask/temurin@17) | `winget install --id EclipseAdoptium.Temurin.17.JDK --exact` |

Homebrew로 설치한 Node.js가 보이지 않으면 `export PATH="$(brew --prefix node@24)/bin:$PATH"`를 실행한다. WinGet에서 패키지를 찾지 못하면 위 공식 설치 파일을 사용한다.

## 3. TypeScript와 CLI

`package-lock.json`과 `cli.mjs`가 있는 작업 폴더에서 실행한다. [npm ci](https://docs.npmjs.com/cli/v11/commands/npm-ci/)는 이 폴더의 기존 `node_modules`를 새로 설치한다. 이미 정상 작동하면 첫 줄은 생략한다.

```sh
npm ci --no-audit --no-fund
node --import tsx -e "console.log('tsx OK')"
node cli.mjs --help
```

배포본은 로컬 `tsx`로 TypeScript 파일을 실행한다. 전역 `tsc` 설치는 필요 없다. 개발 소스에서 타입 검사까지 하려면 `npm ci --include=dev --no-audit --no-fund`로 TypeScript를 포함해 설치하고 `npm run check`를 실행한다. `npm run fonts`는 일본판 1번의 51자 실측 자료가 있는지 확인한다. 자료가 없으면 새 도안 제작·세팅에서는 **반드시** [실측 절차](calibration.md)를 진행한다.

`node cli.mjs help`로 실행을 확인한다. 브라우저나 MCP 등록은 필요 없다. MCP는 사용자가 따로 요청할 때만 연결한다.

## 4. 1번 폰트 실측에 필요한 도구 (새 도안 제작 시 필수)

실측과 표시 검사 스크립트는 TypeScript(`Node.js` + `tsx` + `@napi-rs/canvas`)로 실행되므로 별도 Python 설치는 필요 없다. 아래 환경 변수는 현재 터미널에만 적용되며, 명령마다 새 쉘을 여는 AI 에이전트에서는 다음 호출 시 값이 사라질 수 있다. `npm run measure`·`npm run measure:fit` 등을 실행할 때는 같은 명령에 `JAVA_HOME`, `ANDROID_HOME`, `PATH`를 함께 지정해 실행한다.

**macOS**

```sh
export JAVA_HOME="$(/usr/libexec/java_home -v 17)"
export ANDROID_HOME="$HOME/Library/Android/sdk"
export PATH="$JAVA_HOME/bin:$ANDROID_HOME/platform-tools:$PATH"
```

**Windows PowerShell**

```powershell
$env:JAVA_HOME = Split-Path (Split-Path (Get-Command javac.exe).Source)
$env:ANDROID_HOME = Join-Path $env:LOCALAPPDATA 'Android\Sdk'
$env:Path = "$env:JAVA_HOME\bin;$env:ANDROID_HOME\platform-tools;$env:Path"
```

`JAVA_HOME`은 `bin/javac`가 있는 JDK 17의 최상위 폴더로, `ANDROID_HOME`은 실제 SDK 경로로 맞춘다. Windows에서 `javac.exe`가 다른 버전이나 바로가기를 가리키면 JDK 17 경로를 직접 지정한다.

**Android Studio는 설치하지 않는다.** AI가 터미널에서 공식 ZIP을 직접 내려받아 필요한 도구만 설치한다.

- **ADB 단독 ([Android SDK Platform-Tools](https://developer.android.com/tools/releases/platform-tools))**: `adb`만 필요할 때 바로 내려받아 `PATH`에 추가한다. 실측용 `sdkmanager`를 쓰면 `platform-tools`도 함께 설치된다.
  - macOS: `https://dl.google.com/android/repository/platform-tools-latest-darwin.zip`
  - Windows: `https://dl.google.com/android/repository/platform-tools-latest-windows.zip`
- **실측용 Android SDK (`platform-tools`, `platforms;android-33`, `build-tools;35.0.0`) — [Command Line Tools](https://developer.android.com/studio#command-line-tools-only)만 사용**:
  - macOS (Apple Silicon): `https://dl.google.com/android/repository/commandlinetools-mac_arm64_latest.zip` (또는 `brew install --cask android-commandlinetools`)
  - macOS (Intel): `https://dl.google.com/android/repository/commandlinetools-mac_x86_64_latest.zip`
  - Windows: `https://dl.google.com/android/repository/commandlinetools-win_latest.zip`

이미 `sdkmanager`가 있으면 아래 압축 해제 단계는 건너뛰고 설치 명령만 실행한다. Android SDK 라이선스 동의 프롬프트가 뜨면 사용자 확인을 받은 뒤 진행한다.

**macOS (Apple Silicon 예시 · Intel은 `mac_x86_64` 사용)**

```sh
mkdir -p "$ANDROID_HOME/cmdline-tools" /tmp/pkku-sdk
curl -L -o /tmp/pkku-sdk/cmdline-tools.zip https://dl.google.com/android/repository/commandlinetools-mac_arm64_latest.zip
unzip -q -o /tmp/pkku-sdk/cmdline-tools.zip -d /tmp/pkku-sdk
rm -rf "$ANDROID_HOME/cmdline-tools/latest"
mv /tmp/pkku-sdk/cmdline-tools "$ANDROID_HOME/cmdline-tools/latest"
"$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager" --sdk_root="$ANDROID_HOME" "platform-tools" "platforms;android-33" "build-tools;35.0.0"
```

**Windows PowerShell**

```powershell
New-Item -ItemType Directory -Force "$env:ANDROID_HOME\cmdline-tools", "$env:TEMP\pkku-sdk" | Out-Null
Invoke-WebRequest -Uri https://dl.google.com/android/repository/commandlinetools-win_latest.zip -OutFile "$env:TEMP\pkku-sdk\cmdline-tools.zip"
Expand-Archive -Path "$env:TEMP\pkku-sdk\cmdline-tools.zip" -DestinationPath "$env:TEMP\pkku-sdk" -Force
Remove-Item -Recurse -Force "$env:ANDROID_HOME\cmdline-tools\latest" -ErrorAction SilentlyContinue
Move-Item "$env:TEMP\pkku-sdk\cmdline-tools" "$env:ANDROID_HOME\cmdline-tools\latest"
& "$env:ANDROID_HOME\cmdline-tools\latest\bin\sdkmanager.bat" --sdk_root="$env:ANDROID_HOME" "platform-tools" "platforms;android-33" "build-tools;35.0.0"
```

마지막으로 `javac -version`, `adb version`, SDK 아래 `platforms/android-33/android.jar`와 `build-tools/35.0.0/d8`(Windows는 `d8.bat`)을 확인한다. [앱플레이어 설치와 연결](calibration.md#앱플레이어-설치와-연결)로 이어 간다.
