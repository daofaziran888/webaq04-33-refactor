# 光缆巡检记录

登记光缆区段与杆塔信息，管理光时域测试与故障定位，生成巡线报告与统计。

界面使用 Vue 3 + Vite + TypeScript。业务数据由
`frontend/src/data/` 下的本地数据层提供：首次打开用示例数据播种，之后的登记、筛选与状态流转
结果都持久化在浏览器 `localStorage` 里，刷新或重开浏览器都还在。dev server 已关掉自动打开页面，
启动后按终端打印的地址手工打开。

## 目录结构

```text
.
├── frontend/                 Vue 3 + Vite + TypeScript 前端（唯一运行单元）
│   ├── src/views/Overview.vue            运营概览（路由级懒加载）
│   ├── src/views/CrossModulePanel.vue    跨模块数据流（路由级懒加载）
│   ├── src/views/workbench/              共享工作台（路由级懒加载独立 chunk）
│   │   ├── WorkbenchView.vue             按模块选择通用/巡线报告/故障定位工作台
│   │   ├── WorkbenchShell.vue            各页共用的字段、筛选、表格、登记与导出骨架
│   │   ├── components/                   表头/统计卡/筛选条/表格/登记弹窗/页脚
│   │   ├── useWorkbench.ts               收拢的工作台页面操作（单一实现）
│   │   ├── GenericWorkbench.vue          其余 16 个模块的通用工作台
│   │   ├── ReportWorkbench.vue           巡线报告：确认依据与故障受理核对
│   │   └── FaultWorkbench.vue            故障定位：来源辨认、报告核查补齐
│   ├── src/api/local-service.ts          共享读服务：元数据/筛选/列表/导出/概览
│   ├── src/api/workbench-service.ts      工作台写服务：登记/动作流转/报告→故障受理
│   ├── src/domain/report-intake.ts       报告受理边界纯逻辑（仅已确认报告可受理）
│   ├── src/domain/           每个模块独立数据计算与状态逻辑
│   ├── src/data/             模块元数据 / 示例数据 / localStorage 持久化
│   ├── e2e/                  零依赖 CDP 端到端核验（系统 Chromium，npm run e2e）
│   └── vite.config.ts        dev server 配置（open: false，无 /api 代理）
├── .gitignore
└── docker-compose.yml
```

## 启动

```bash
cd frontend
npm ci
npm run dev
```

前端默认监听 `http://127.0.0.1:5173/`，dev server 不会自动打开浏览器，需要自己访问。

生产构建：

```bash
cd frontend
npm run build
```

## 业务模块

| 模块 | 目录 | 业务对象 | 主要字段 |
| --- | --- | --- | --- |
| 光缆区段 | `segment` | 光缆区段 | 区段编号、起点位置、终点位置 |
| 杆塔记录 | `pole` | 杆塔记录 | 杆塔编号、杆塔类型、经纬坐标 |
| 光时域测试 | `ot` | 光时域测试 | 区段编号、测试波长、衰减值 |
| 接头记录 | `splice` | 接头记录 | 接头编号、接头位置、熔接损耗 |
| 路径变更 | `route` | 路径变更 | 原路径、新路径、变更原因 |
| 故障定位 | `fault` | 故障定位 | 区段编号、断点距离、发现时间 |
| 抢修记录 | `recover` | 抢修记录 | 故障编号、抢修方案、恢复时间 |
| 余量记录 | `margin` | 余量记录 | 区段编号、备缆长度、盘留位置 |
| 仪器台账 | `device` | 仪器台账 | 仪器编号、仪器型号、校准日期 |
| 现场照片 | `photo` | 现场照片 | 照片编号、拍摄对象、杆塔编号 |
| 鸟害记录 | `colony` | 鸟害记录 | 区段编号、鸟粪等级、防护措施 |
| 标识标记 | `posted` | 标识标记 | 标桩编号、标桩类型、位置描述 |
| 巡线合同 | `contract` | 巡线合同 | 合同文档号、巡线范围、服务商名 |
| 巡线安排 | `plan` | 巡线安排 | 区段编号、计划日期、巡线人员 |
| 巡线报告 | `report` | 巡线报告 | 巡线日期、区段编号、发现问题 |
| 资料归档 | `archive` | 资料归档 | 档案编号、归档日期、档案类型 |
| 统计数据 | `stats` | 统计数据 | 统计月份、巡线里程、故障次数 |
| 巡线交接 | `handover` | 巡线交接 | 交出人员、接手人员、交接区段 |

## 约定

- 路由按页面懒加载：冷载运营概览只拉取概览所需 chunk，工作台与跨模块面板按需加载，
  书签路径（如 `/fault`、`/report`）保持不变。
- 工作台共用 `src/views/workbench/` 的骨架组件与 `useWorkbench`，页面操作只有一份实现；
  读取统一走 `src/api/local-service.ts`，登记、动作流转与跨模块受理走
  `src/api/workbench-service.ts`。
- 字段、状态、动作与流转目标集中在 `frontend/src/data/modules.ts`；示例数据在
  `frontend/src/data/seed.ts`。
- 状态流转由 `workbench-service.ts` 统一落盘，模块级字段校验和动作规则在
  `frontend/src/domain/<模块>.ts`，共享页面不写业务判断；每条记录的动作名称与回执
  只追加在自己的 `actionLogs` 上。
- 巡线报告 → 故障定位的受理边界见 `src/domain/report-intake.ts`：只有「已确认」且命中
  断缆/衰减/损耗异常的报告才能被故障工作台受理；受理记录带 `来源报告Id` 独立新增，
  与同内部编号的原故障互不覆写；重复受理与补齐幂等。
- 想回到初始数据：清掉浏览器里 `fiber-patrol-desk:entries` 这一项，或调用 `resetModule(模块)`。

## 核验

```bash
cd frontend
npm ci
npm run typecheck   # 类型检查
npm test            # Vitest 领域与受理边界单测
npm run build       # 生产构建（按路由产出独立 chunk）
npm run e2e         # 生产构建 + 系统 Chromium 的端到端核验（需先 build）
```
