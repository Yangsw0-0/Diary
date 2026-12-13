import { FootprintsPanel } from '@/features/footprints/FootprintsPanel'
import '@/features/footprints/journal.css'
import { SparkPanel } from '@/features/spark/SparkPanel'
import type { SparkRepository } from '@/domain/SparkRepository'
import { WordCloudPanel } from '@/features/wordcloud/WordCloudPanel'
import type { WordCloudRepository } from '@/domain/WordCloudRepository'
import { NodesPanel } from '@/features/nodes/NodesPanel'
import { createElement } from 'react'
import { BookOpenText, Milestone, Tags, Orbit, Sparkles, Footprints } from 'lucide-react'
import type { DiaryRepository } from '@/domain/DiaryRepository'
import type { NodeRepository } from '@/domain/NodeRepository'
import { createDiaryPanels } from '@/features/diary/DiaryPanels'
import { CrepeEditorAdapter } from '@/infrastructure/CrepeEditorAdapter'
import { TagCompletion } from '@/application/TagCompletion'
import { TagVisibility } from '@/application/TagVisibility'
import { createTagsPanels } from '@/features/tags/TagsPanels'
import { openExternalLink } from '@/infrastructure/openExternalLink'
import { ModuleRegistry } from './moduleRegistry'
import { createServices } from './services'
import type { WorkspaceGateway } from '@/application/WorkspaceService'
import type { AttachmentGateway } from '@/application/AttachmentService'

/** Composition root. Stateful services are created once, outside React rendering. */
export function createApp(
  repository?: DiaryRepository,
  workspaceGateway?: WorkspaceGateway,
  attachmentGateway?: AttachmentGateway,
  nodeRepository?: NodeRepository,
  cloudRepository?: WordCloudRepository,
  sparkRepository?: SparkRepository,
) {
  const services = createServices(
    repository,
    workspaceGateway,
    attachmentGateway,
    nodeRepository,
    cloudRepository,
    sparkRepository,
  )
  const completion = new TagCompletion((prefix) =>
    services.tagIndex.getCompletionCandidates(prefix),
  )
  const diaryPanels = createDiaryPanels(
    services.session,
    services.attachments,
    (date) =>
      new CrepeEditorAdapter(
        {
          onUpload: async (file) =>
            (await services.attachments.importFile(date, file)).attachment.relativePath,
          previewUrl: (url) => services.attachments.previewUrl(date, url),
        },
        completion,
      ),
  )
  const tagPanels = createTagsPanels(
    services.tagIndex,
    services.tags,
    services.session,
    services.attachments,
    new TagVisibility(window.localStorage),
    { open: openExternalLink },
  )
  const registry = new ModuleRegistry('diary')
  registry.register({
    id: 'diary',
    label: '日记',
    Icon: BookOpenText,
    listLabel: '日记列表',
    detailLabel: '日记正文',
    List: diaryPanels.List,
    Detail: diaryPanels.Detail,
    Provider: diaryPanels.Provider,
  })
  registry.register({
    id: 'tags',
    label: '标签',
    Icon: Tags,
    listLabel: '标签列表',
    detailLabel: '标签内容',
    List: tagPanels.List,
    Detail: tagPanels.Detail,
    Provider: tagPanels.Provider,
  })
  const palette = services.nodePalette
  registry.register({
    id: 'nodes',
    label: '节点',
    Icon: Milestone,
    layout: 'canvas',
    detailLabel: '节点画布',
    Detail: (props: { active?: boolean }) =>
      createElement(NodesPanel, {
        session: services.nodes,
        palette,
        active: props.active ?? true,
      }),
  })
  registry.register({
    id: 'wordcloud',
    label: '词云',
    Icon: Orbit,
    layout: 'canvas',
    detailLabel: '词云画布',
    Detail: (props: { active?: boolean }) =>
      createElement(WordCloudPanel, {
        session: services.wordCloud,
        index: services.tagIndex,
        diary: services.session,
        active: props.active ?? true,
      }),
  })
  registry.register({
    id: 'footprints',
    label: '足迹',
    Icon: Footprints,
    layout: 'canvas',
    detailLabel: '足迹记录',
    Detail: FootprintsPanel,
  })
  registry.register({
    id: 'spark',
    label: '灵感',
    Icon: Sparkles,
    layout: 'canvas',
    detailLabel: '灵感便签',
    Detail: (props: { active?: boolean }) =>
      createElement(SparkPanel, {
        palette: services.sparkPalette,
        session: services.spark,
        active: props.active ?? true,
      }),
  })
  registry.validate()
  return { services, registry }
}
