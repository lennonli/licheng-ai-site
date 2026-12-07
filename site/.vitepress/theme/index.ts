import DefaultTheme from 'vitepress/theme'
import { Fragment, h, defineComponent, computed, provide } from 'vue'
import { dataSymbol, useData } from 'vitepress'
import CaseFilter from './CaseFilter.vue'
import CtlDealsSearch from './CtlDealsSearch.vue'
import ArticleTools from './ArticleTools.vue'
import BackButton from './BackButton.vue'
import BackToTopButton from './BackToTopButton.vue'
import HomeSearchBox from './HomeSearchBox.vue'
import HomePopularPages from './HomePopularPages.vue'
import InstallPrompt from './InstallPrompt.vue'
import WeChatContact from './WeChatContact.vue'
import LiquidGlassManager from './LiquidGlassManager.vue'
import './custom.css'
import './liquid-glass.css'

export default {
  extends: DefaultTheme,
  Layout: defineComponent({
    setup() {
      const data = useData()
      provide(dataSymbol, {
        ...data,
        theme: computed(() => {
          const rawSidebar = data.frontmatter.value.pageSidebar || []
          const hasUsefulSidebar =
            Array.isArray(rawSidebar) &&
            (rawSidebar.length > 1 || rawSidebar.some((item: { items?: unknown[] }) => Array.isArray(item?.items) && item.items.length > 0))
          return { ...data.theme.value, sidebar: hasUsefulSidebar ? rawSidebar : [] }
        })
      })
      return () => h(DefaultTheme.Layout, null, {
        'doc-before': () => data.frontmatter.value.reading ? h('nav', { class: 'reading-context', 'aria-label': '系列阅读位置' }, [
          h('a', { href: data.frontmatter.value.reading.parent }, data.frontmatter.value.reading.title),
          h('span', `阅读进度 ${data.frontmatter.value.reading.index} / ${data.frontmatter.value.reading.total}`)
        ]) : null,
        'layout-bottom': () => h(Fragment, null, [h(WeChatContact), h(BackToTopButton), h(LiquidGlassManager)])
      })
    }
  }),
  enhanceApp({ app }) {
    app.component('CaseFilter', CaseFilter)
    app.component('CtlDealsSearch', CtlDealsSearch)
    app.component('ArticleTools', ArticleTools)
    app.component('BackButton', BackButton)
    app.component('HomeSearchBox', HomeSearchBox)
    app.component('HomePopularPages', HomePopularPages)
    app.component('InstallPrompt', InstallPrompt)
  }
}
