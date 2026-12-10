import { createRouter, createWebHistory } from 'vue-router'

// 路由级代码分割：运营概览冷载不再拉取工作台所需的独立资源；
// 路径保持 /:moduleKey 不变，/fault、/report 等既有书签继续可用。
const router = createRouter({
  history: createWebHistory(),
  routes: [
    {
      path: '/',
      name: 'overview',
      component: () => import('@/views/Overview.vue'),
    },
    {
      path: '/cross-module',
      name: 'cross-module',
      component: () => import('@/views/CrossModulePanel.vue'),
    },
    {
      path: '/:moduleKey',
      name: 'module',
      component: () => import('@/views/workbench/WorkbenchView.vue'),
      props: true,
    },
  ],
})

export default router
