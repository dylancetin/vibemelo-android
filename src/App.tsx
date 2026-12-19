import { useEffect, useState } from 'react'
import { AnalysingScreen } from './AnalysingScreen'
import { device, engine, errorMessage, type TakeAnalysis } from './engine'
import { RecordScreen } from './RecordScreen'
import { ResultScreen } from './ResultScreen'

type Screen =
  | { name: 'record'; notice?: string }
  | { name: 'analysing'; source: string }
  | { name: 'result'; analysis: TakeAnalysis }

/** One flow: record a take, analyse it, look at its notes, record again. Nothing persists. */
export function App() {
  const [screen, setScreen] = useState<Screen>({ name: 'record' })

  const analyse = (source: string) => {
    setScreen({ name: 'analysing', source })
    engine
      .analyze()
      .then(analysis => setScreen({ name: 'result', analysis }))
      .catch(error => setScreen({ name: 'record', notice: `Analysis failed: ${errorMessage(error)}` }))
  }

  // Debug builds only: `adb shell am start -n <app>/.MainActivity --es wav <path>` analyses that file instead of the mic.
  useEffect(() => {
    const path = device.debugInputWav()
    if (path === undefined) return
    try {
      engine.loadWav(path)
      analyse(path.split('/').pop() ?? path)
    } catch (error) {
      setScreen({ name: 'record', notice: `Can't load ${path}: ${errorMessage(error)}` })
    }
  }, [])

  switch (screen.name) {
    case 'record':
      return <RecordScreen key="record" notice={screen.notice} onRecorded={() => analyse('your take')} />
    case 'analysing':
      return <AnalysingScreen source={screen.source} />
    case 'result':
      return <ResultScreen analysis={screen.analysis} onRecordAgain={() => setScreen({ name: 'record' })} />
  }
}
