# Winter Starlight · TikTok LIVE 圣诞 AR 互动礼物原型 (V15.2)

基于 **MediaPipe FaceLandmarker + 双纯黑底 VAP 特效视频 + 60fps HTML5 Canvas 微粒引擎** 构建的零构建静态 Web AR 互动礼物原型，面向 TikTok LIVE 圣诞节礼遇直播场景。

- **Live Demo**：https://wyrwyyr.github.io/christmas-ar-demo/
- **Source Code**：https://github.com/wyrwyyr/christmas-ar-demo

## 1. 核心玩法与状态机 (`app.js V15.2`)

| 状态 | 触发条件 | 视觉与防遮挡设计 |
| :--- | :--- | :--- |
| `IDLE` | 初始状态 / 退场复位 | 100% 原始水平镜像摄像头画面，零遮挡、零贴纸 |
| `PLAYING_GIFT` | `mouthSmile >= 0.36`（One-Shot 锁存） | `screen` 控光叠加 `assets/gift_vfx.mp4` + 60 颗避让人脸中心的 3 层景深雪花 |
| `PLAYING_BURST` | `jawOpen >= 0.34`（闭嘴 `< 0.18` 重置解锁） | 暂停主秀，以 `1.65x` 速率播放无云雾悬浮爆发视频 `assets/burst_vfx.mp4` 2.4 秒 + 极光冲击波 + 120 颗微粒 |
| `UNIFIED_EXIT` | 主秀播完或爆发 2.4 秒结束自动进入 | 单一 `masterAlpha` 同步渐隐（约 0.85 秒）+ 90 颗余晖星尘上浮消散，不切回圣诞树 |

## 2. 启动方法

### 方式一：直接访问在线 Demo（推荐）
打开 https://wyrwyyr.github.io/christmas-ar-demo/，点击「开启摄像头体验」并授予浏览器摄像头权限（无摄像头设备可直接点击「无摄像头 · 模拟模式」体验完整双动作流程）。

### 方式二：本地静态服务运行
本项目为零构建纯静态工程，无需 `npm install`：
```bash
git clone https://github.com/wyrwyyr/christmas-ar-demo.git
cd christmas-ar-demo
python3 -m http.server 3005
```
在浏览器中访问 `http://localhost:3005`。

## 3. 测试设备、浏览器与性能测试条件

- **实测设备与浏览器**：MacBook Air / Google Chrome（桌面端）
- **性能测试条件**：开启前置摄像头实时人脸检测（MediaPipe `FaceLandmarker` GPU Delegate，推理节流至 **20 Hz / 50ms**），Canvas 60fps 主循环叠加 `screen` 视频混合与实时微粒渲染，禁用主循环 `ctx.shadowBlur`，全部光晕采用启动预渲染离屏 Sprite。
- **实测结果**：桌面端公网链接稳定 **60 FPS**，点击页面右上角 FPS 胶囊可展开查看实时帧率、推理频率、活跃粒子数、微笑/张嘴置信度及状态机阶段；切后台时通过 `visibilitychange` 自动休眠省电。

## 4. 已知限制

1. **移动端内置 WebView 限制**：国内部分移动端应用内置浏览器（如微信安卓 X5 内核）会接管 `<video>` 渲染层，限制 Canvas 对隐藏视频元素的抓帧与滤镜混合；建议在桌面端 Chrome / Edge 浏览器中体验完整 AR 效果。
2. **首次加载网络依赖**：MediaPipe WASM 与人脸模型托管于 `cdn.jsdelivr.net` 与 `storage.googleapis.com`，在受限网络环境下若模型拉取超时，可点击底部「模拟微笑」「张嘴炸裂」降级体验完整视觉演出。
