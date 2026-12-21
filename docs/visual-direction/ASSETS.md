# 素材与复现

2026-09-12，全部由内置 imagegen 生成（AI 生成素材），非望远镜实拍。

使用权：下表素材均为本项目通过内置 imagegen 原创生成，不含第三方受版权保护的素材；项目可自由使用、修改与再生成。外部天文参考仅用于形态研究，未嵌入交付内容；若后续直接引用，需按各来源许可（如 ESO CC BY 4.0）署名。运行时资源（纹理、几何体、材质）在组件卸载时释放（RiverVeil.tsx、MiraTail.tsx 的 effect 清理）。

| 文件 | 用途 | 当前状态 |
|---|---|---|
| dreamlike.png | 已选色彩与气质参考 | 仅概念图 |
| epic.png | 已选纵深与尺度参考 | 仅概念图 |
| ../../experiments/assets/river-density-v1.png | 单层灰度气流密度；亮度→透明度，着色交给 shader | 2172×724 PNG，990285 bytes；实验可用，尚未做交付压缩 |
| ../../public/materials/river-density-v1.webp | 光河正式场景素材 | 77766 bytes；随生产构建复制 |
| ../../experiments/assets/surface-density-v1.png | 红巨星星面灰度，上一版 | 3257888 bytes；仅源文件。赤道有一圈连通亮脉，正式场景已不再使用 |
| ../../public/materials/surface-density-v1.webp | 上一版红巨星星面 | 584140 bytes；保留作对照，运行时不加载 |
| ../../experiments/assets/surface-density-v2.png | 红巨星星面灰度原始素材 | 640644 bytes；仅源文件。赤道与其余纬度同为断开的对流 |
| ../../public/materials/surface-density-v2.webp | 红巨星星面正式素材 | 141836 bytes；随生产构建复制 |
| ../../experiments/assets/companion-surface-density-v1.png | 伴星星面灰度原始素材 | 703866 bytes；仅源文件。细颗粒，无赤道亮带 |
| ../../public/materials/companion-surface-density-v1.webp | 伴星星面正式素材 | 381172 bytes；随生产构建复制。不参加入场门禁 |
| ../../experiments/assets/river-flow-v1.png | 光河流线灰度原始素材 | 1280×576 PNG，221564 bytes；2026-10-22 由 Grok Build 的 image_gen 生成（提示词见下文）；仅源文件 |
| ../../public/materials/river-flow-v1.webp | 光河流线正式素材：顺流向的长丝，只叠加在体积层上（max），不参加入场门禁 | 1280×576 WebP，15466 bytes；由源文件经竖向 1.4px 模糊与高光软压缩（中心主脊压到约 0.69）得到；随生产构建复制 |
| ../../public/materials/entry-still-v5.jpg | 加载遮罩与静态后备共用的记录静帧 | 117100 bytes。本项目自身场景的基线法捕获（非外部素材，无第三方权利）；来源场景版本与捕获命令见同目录 entry-still-v5.SOURCE.txt；#24 引入、#29（11）按 01/02 后新美术重制，#62 从验收版 b53ed9e 重采为 v2，2026-10-22 从 HDR / 光河改版 da2fad0 重采为 v3，2026-11-04 从活体巨星改版 5f8c926（#132）重采为 v4，2026-12-15 从巴洛克光河改版 8101eb1 重采为 v5（v2、v3、v4 已删除，见 git 历史） |

密度图生成约束：纯黑底；单条水平银白薄雾，右窄左宽；细丝与涡流；四边柔和淡出；无星星、双星、文字、颜色或光源；用于弯曲网格的局部纹理。原始文件保持不变。无需假设 PNG 有 alpha，shader 直接读取灰度。

流线图生成约束（2026-10-22）：纯黑底；单条水平银白气流，右窄左宽；由许多顺流向、近似平行的细长丝组成，带一条更亮的连续主脊；不出现闭合涡旋、螺旋或圆环；四边柔和淡出；无星星、星体、文字、颜色或光源。生成器不接受 3:1，因此为 20:9。处理命令：`magick river-flow-v1.png -colorspace Gray -morphology Convolve Blur:0x1.4,90 -fx "u<0.4 ? u*1.2 : 0.48 + (u-0.4)*0.35" -quality 82 -define webp:method=6 river-flow-v1.webp`。

这张图不是无缝纹理，不可直接 RepeatWrapping 做无限滚动。实验使用小幅正弦 UV 扰动及独立边缘渐隐。后续若需方向明确的持续输运，应设计流场/平铺素材并单独检查接缝。

原始概念生成记录位于当前任务的 imagegen 输出。外部天文参考在前期用于形态研究，未直接嵌入本实验：

- https://science.nasa.gov/photojournal/mira-soars-through-the-sky/
- https://www.solarsystemscope.com/textures/
- https://www.eso.org/public/copyright/

## 环境音（2026-09-17，#22）

环境音为原创程序化合成（WebAudio 振荡器 + 程序化生成噪声 + LFO，见
`src/lib/ambientGraph.ts`），不含音频文件，不含第三方受版权保护的素材，无旁白
与歌词；项目可自由使用、修改与再生成。试听材料与生成方式：
`../design-audit-2026-09-17/evidence/ambient-sample.wav`（同目录
`ambient-sample.md` 记录生成命令与声音设计）。

## 检查复现

在项目根启动 `npm run dev -- --host 127.0.0.1 --port 5186 --strictPort`，随后运行：

```
node experiments/verify-river.mjs
npx tsc --ignoreConfig --noEmit --target es2023 --module esnext --moduleResolution bundler --skipLibCheck experiments/river-study.ts
npx eslint experiments/river-study.ts
```

agent-browser CLI 在本机不可用，因此本轮浏览器验证使用仓库已安装的 Playwright。检查脚本不会覆盖正式项目用例。截图只是有限视角可行性证据，不能表示与概念图等质或真实手机性能通过。
