export interface SparkFile {
  readonly json: string
  readonly revision: string
}
export interface SparkRepository {
  read(): Promise<SparkFile | null>
  save(json: string, expectedRevision: string | null, force: boolean): Promise<SparkFile>
}
