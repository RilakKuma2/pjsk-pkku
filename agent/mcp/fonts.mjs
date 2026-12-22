import './runtime.ts'
import { measured, measuredCharacters, measuredMode } from '../src/fontData.ts'
if (measured(1)) {
  const chars = measuredCharacters()
  console.log('1번 인게임 실측 ' + chars.length + '자', measuredMode)
  if (!chars.includes('U')) console.log('U 미측정 · calibration.md의 56번 추가 측정을 확인하세요.')
} else {
  console.error('1번 실측 자료가 없습니다. calibration.md의 측정 절차를 확인하세요.')
  process.exitCode = 1
}
