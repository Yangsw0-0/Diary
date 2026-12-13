import { createContext, useContext, type PropsWithChildren } from 'react'
import type { JournalSidecars } from '@/application/JournalSidecars'
import type { DiarySession } from '@/application/DiarySession'
import type { SparkSession } from '@/application/SparkSession'
import type { NodesSession } from '@/application/NodesSession'
import type { Anchor } from '@/domain/Footprints'

export interface JournalWorkspace {
  root: string
  sidecars: JournalSidecars
  diaries: DiarySession
  spark: SparkSession
  nodes: NodesSession
  jump: { date: string; anchor: Anchor } | null
}
const JournalContext = createContext<JournalWorkspace | null>(null)
export function JournalProvider({
  value,
  children,
}: PropsWithChildren<{ value: JournalWorkspace }>) {
  return <JournalContext.Provider value={value}>{children}</JournalContext.Provider>
}
export const useJournal = () => useContext(JournalContext)
