# 붙여넣기 전용 도안 만들기

**기본은 폰트 1번으로 한 장에 한 줄씩 붙여넣기다.** 위치, 크기, 기울임, 회전, 색을 게임 태그에 넣고 사용자가 레이어를 움직이거나 설정을 바꾸지 않게 한다. 아래에서 위로 쌓는다.

게임 한계는 **150장**, 기본 목표는 **149장 이내**다. 149장이면 한 자리가 남는다. 시작 전에 한 장당 한 번 붙이고 사용자 요청에 따라 80장, 100장 등으로 줄일 수 있음을 설명한다. 150장을 요청한 경우만 마지막 자리까지 쓴다. 완료 시 실제 장수와 붙여넣기 횟수를 알린다.

[공통 그림·글꼴 팁](drawing.md) · [에이전트 작업 순서](AGENTS.md)

## 1. 첫 레이어부터 고정할 값

| 항목 | 일본판 기본판 |
| --- | --- |
| 글자 | `texts`만 1~150장. 한 장에 보이는 글자 하나. 태그까지 UTF-16 60단위 이내, 줄바꿈 없음 |
| 편집 메뉴 | 폰트 1, 기본 크기 24, 왼쪽 정렬 `513`, 줄 간격 0, 글자색 1, 외곽선 0%와 색 1 |
| 레이어 | 위치 (0, 0), 배율 (1, 1), 회전 0°, 표시, 잠금 해제. `objectData.layer`는 0부터 시작 |
| 기준 | 1830×813. 원본의 한 점 (u, v)을 보드 (915 + s × (u − u₀), 406.5 + s × (v − v₀))로 옮긴다. 중심 (u₀, v₀)과 배율 s는 전 레이어에 공유 |

처음에는 선택한 목표의 약 80~90%를 쓴다. 인물은 [머리카락 테두리와 눈](drawing.md#인물-도안의-최우선-기준)을 최우선으로 구현하고 남은 장수도 이 두 부분의 보정에 먼저 쓴다. 실제 붙여넣기용 기본 외곽선으로 다시 그려 머리끝이 뭉치거나 눈매가 달라지지 않았는지 원본과 비교한다. 좌표는 원본 전체 기준으로 기록한다. 잘라낸 미리보기의 좌표에는 잘라낸 시작점을 더한다.

## CLI로 한 줄씩 만들기

아래 요청을 `draw.json`으로 저장하고 `node cli.mjs draw --file draw.json`을 실행한다. 응답의 `preview` 경로에서 PNG를 확인한다.

`draw`의 새 보드는 `pasteOnly:true`다. 아래는 목표를 80장으로 줄인 예다. `budget`은 수정과 추가 작업에도 유지된다. 이미 위치가 들어 있는 `paste`에는 좌표를 중복 지정하지 않는다.

```json
{"board":"portrait","revision":0,"budget":80,"items":[
  {"kind":"glyph","glyph":"●","x":915,"y":406,"w":200,"h":130,"hex":"#ccd2c1"},
  {"kind":"paste","text":"<#352544><size=36><rotate=-15>⌒","x":915,"y":365},
  {"kind":"paste","text":"<pos=76><voffset=12><#ffffff><size=9>●"}
]}
```

`glyph`와 `mark`는 위치를 태그로 변환한다. `paste`에 위치 태그가 없을 때는 `x,y`를 주면 자동 계산한다. 회전은 `paste` 안에 `<rotate>`로 넣는다. 60단위를 초과하면 단순한 획으로 바꾼다. `edit`으로 위치를 고칠 때는 `item` 전체를 교체한다. `read`에서 모든 레이어의 중심이 (915, 406.5)이고 실제 위치는 원문에 들어 있는지 검사한다.

[테두리와 이음선](drawing.md#테두리와-이음선)도 확인한다. 특히 같은 색 면을 겹칠 때는 안쪽 선이 눈이나 볼을 가로지르지 않게 한다.

## 2. 위치가 들어간 한 줄 만들기

```text
<pos=-75><voffset=55><#564574><size=67.98><scale=1.1078>●
```

- `<#…>`는 채움색, `<size>`는 글자 자체의 크기, `<scale>`은 가로 배율이다. `●`는 타원, `♦`는 머리끝, `⌒`는 눈매, `（`와 `ノ`는 긴 곡선에 쓴다.
- `<i>`로 기울이고 가로 배율에 음수를 쓰면 반대 방향으로 뒤집을 수 있다. `<i angle=-75>`의 수치는 기울임 값이다. `<rotate=-25>`는 시계 방향 25°다. `<scale>`과 `<rotate>`는 마지막 것만 적용되므로 회전할 때는 원하는 비율에 가까운 `■`, `▌`, `▄` 등을 고른다.
- [글자 맞춤](src/lettering.ts)의 `fitGlyph`로 중심과 폭·높이를 잡고 [위치 변환](src/guide/paste.ts)의 `positionedText`에 넘긴다. 폰트 1, 외곽선 색 1, 무회전, 양의 배율 등 지원 조건을 벗어나면 결과가 없다. `fitGlyph`의 결과 자체는 크기 96, 가운데 정렬이다. 반환된 문자열만 새 기본 레이어에 넣는다.
- 회전·반전·굵은 글자는 먼저 위치 태그 없이 기본 레이어에 렌더링한다. 목표 중심에서 실제 획의 경계 상자 중심을 빼서 오른쪽 차이 dx, 위쪽 차이 dy를 구한다. `pos = round(2 × dx / (dx < 0 ? 3 : 1))`, `voffset = round(2 × dy)`를 붙이고 다시 잰다. 이 방식은 기본 정렬의 단일 글자용 근사다. [pastePosition](src/text.ts)은 여백 32를 내부에서 더하므로 측정한 차이에 중복 적용하지 않는다.
- 한 줄이 길면 값이 0인 위치, 기본 크기 24, 배율 1을 생략하고 숫자 소수 자릿수를 줄인다. 크기를 바꾸면 높이와 폭이 함께 변한다. 폭은 `size × |scale|`도 대조한다. 60자 안에서도 게임이 거절할 수 있으니 원문을 자르지 않는다.
- 비슷한 색의 면끼리 겹쳐 생긴 선은 [단색 면](drawing.md#붙여넣기만으로-이음선-가리기)으로 안쪽만 가린다. 완성 후에는 원문만 붙이는 기본판을 유지하되, 밝은 볼·이마·머리카락 등 경계선 완화 효과가 큰 약 20개 레이어에 대해 `枠線サイズ` 0% 유지 + 텍스트 편집 창 아래쪽 `枠線カラー` 변경 보정을 선택 사항으로 제안한다.

## 3. 실행 예시

`agent/`에서 의존성을 설치하고 [1번 실측 51자](calibration.md)를 준비한 뒤 실행한다. 예시는 타원 한 장과 가림 면 한 장을 만든다. 직접 작성한 도안은 `lines`에 아래에서 위 순서로 각 줄을 넣는다. 기존 작업을 덮어쓰지 않도록 매번 새 폴더에 저장한다.

```sh
node --import tsx --input-type=module <<'JS'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { picture } from './mcp/runtime.ts'
import { DEFAULT_BUDGET, MAX, pack, unpack } from './src/model.ts'
import { fitGlyph, fitMark } from './src/lettering.ts'
import { pasteLayer, positionedText } from './src/guide/paste.ts'

const oval = fitGlyph({glyph:'●', x:915, y:406, w:200, h:130, hex:'#ccd2c1',
  fontId:1, outlineColorId:1, centerInk:true})
const lines = [positionedText(oval), fitMark({x:915,y:406,w:90,h:40,hex:'#9ca38d'}).text]
const budget = DEFAULT_BUDGET // 사용자가 요청한 장수가 있으면 1~150 안에서 지정
if (!Number.isInteger(budget) || budget < 1 || budget > MAX || !lines.length || lines.length > budget)
  throw Error('레이어 수 확인')
const layers = lines.map((text,i) => pasteLayer(text, i+1))
const card = pack(layers)
const {png,missing} = picture(unpack(card),1830)
if (missing.length) throw Error('누락된 글자 ' + missing.join(' '))
mkdirSync('local',{recursive:true})
const out = mkdtempSync('local/paste-')
writeFileSync(out+'/steps.txt',lines.join('\n'))
writeFileSync(out+'/profile.json',JSON.stringify(card,null,2))
writeFileSync(out+'/preview.png',png)
console.log(out)
JS
```

`create('texts')`의 내부 기본 외곽선 색은 2다. `pasteLayer`는 게임 기본판의 1로 맞춘다. `steps.txt`가 한 줄씩 붙여넣을 원문이다. 전체 그림도 같은 크기로 렌더링해 글자 누락, 이음선, 화면 밖으로 나간 획을 확인한다.

## 4. 전달

게임에 그대로 붙일 도안은 모든 레이어가 기본값인지 확인한다. `export`의 `.steps.txt`에서 한 줄씩 복사한다. 수동 설정이 필요한 결과는 붙여넣기 전용으로 전달하지 않는다. 원문과 보정본의 순서를 맞추고, 외곽선은 색 ID와 팔레트 순번을 구분해 기록한다. 완성한 `profile.json`을 공개할 때는 [등록 절차](../README.md#도안-등록)를 따른다.
