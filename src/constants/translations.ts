// Translations for Mira Cosmic River - Cinematic Experience
// Romantic copy for the love letter narrative

export const TRANSLATIONS = {
  en: {
    // Cinematic opening (3 text fades)
    cinematic1: 'In all this vastness, we found each other.',
    cinematic2: 'Drawn together. Moving onward.',
    cinematic3: 'Behind us, a river of light.',

    // Title and subtitle — the subtitle is 终幕那句 (#88): it closes the full
    // cinematic and then stays at the lower edge through free viewing.
    title: 'Mira',
    subtitle: 'Together, Until the End of Time',

    // Star info cards: the first line says the relationship; the science
    // paragraph follows whole, as the second line (#89).
    miraA: 'Mira A',
    miraAFirstLine: 'The light keeps changing. This is the night you caught.',
    miraADesc: 'Red Giant. 300× the Sun\'s radius. Pulsing every 332 days. Temperature: 3,000K.',
    phaseDaysToMax: 'About {n} days to next maximum',
    phaseDaysToMin: 'About {n} days to next minimum',
    phaseAtMaximum: 'At maximum light',
    phaseAtMinimum: 'At minimum light',
    phaseBrightening: 'Brightening',
    phaseFading: 'Fading',
    milestoneMaximum: 'Mira is at its brightest this cycle',
    milestoneMinimum: 'Mira is at its faintest this cycle',
    miraB: 'Mira B',
    miraBFirstLine: 'It is still right beside the other. Any day you come, it is here.',
    miraBDesc: 'White Dwarf. Accreting matter from its companion. One day, it may trigger a nova.',
    tailLabel: 'The Tail',
    // The tail card's first line (#91): the road sentence — the science paragraph
    // follows whole, as the second line.
    tailFirstLine: 'The way we came, left as a river of light.',
    tailDesc: '13 light-years long. Discovered by GALEX in 2007. The longest stellar tail ever observed.',

    // UI
    interactionHint: 'Drag to Rotate · Scroll to Zoom',
    interactionHintMobile: 'Drag to Rotate · Pinch to Zoom',
    // 「我自己看」(#90): leaving the full cinematic early, in the viewer's own
    // words — never a "skip". The pill it sits on stays clear of the language
    // switch beside it.
    lookMyself: 'I’ll look myself.',
    replayOpening: 'Full cinematic',
    pause: 'Pause',
    resume: 'Resume',
    returnToView: 'Main view',
    // 「更多」 (#111): the compact bar's overflow — 暂停 (after graduation), the full
    // cinematic and the language switch tuck behind it in one quiet word.
    moreMenu: 'More',
    loading: 'Loading Mira...',

    // Ambient sound (#22): opt-in, honest states — pending never claims to be playing
    ambientSound: 'Ambient sound',
    ambientTapToStart: 'Tap to start ambient sound',
    ambientStarting: 'Starting ambient sound…',
    ambientRetry: 'Retry ambient sound',
    // The compact bar's words for the same three states (#151). The long ones do
    // not fit its row at 320 wide.
    ambientTapToStartCompact: 'Tap for sound',
    ambientStartingCompact: 'Starting…',
    ambientRetryCompact: 'Tap to retry',

    // 今晚的 Mira (#23): the fixed companionship phrase and the save flow's honest
    // states — a lost scene is never passed off as a live capture
    tonightSave: 'Tonight\'s Mira',
    tonightPhrase: 'Drawn to each other, travelling together',
    tonightAddDate: 'Add the date',
    tonightAddPhrase: 'Add the phrase',
    tonightDownload: 'Save image',
    tonightSaving: 'Saving…',
    tonightSaved: 'Tonight\'s Mira is saved',
    tonightRetry: 'Retry saving',
    tonightFailed: 'Saving failed — tonight\'s frame is still here',
    tonightSceneLost: 'The scene is restoring — save again once it returns',
    // 双星出画 (#114): the notice the offscreen preview carries, and the way back.
    tonightOffscreen: 'The pair is out of frame',
    tonightRecapture: 'Return to the main view and retake',
    tonightClose: 'Close',

    // Static fallback (#24): WebGL unavailable or the context lost. Honest copy —
    // the recorded still never poses as the live, explorable scene.
    sceneUnavailableTitle: 'Tonight’s sky can’t open right now',
    sceneUnavailableBody: 'This device or browser can’t run the 3D scene. What you see is a recorded still of Mira — not the live scene, and not explorable.',
    sceneLostTitle: 'The scene went dark for a moment',
    sceneLostBody: 'The graphics connection was lost. A recorded still of Mira is holding the place — not the live scene, and not explorable.',
    sceneRetry: 'Retry',
    stillCaption: 'Recorded still · scene version {version}',

    // Closing message
    closingMessage: 'We are made of starstuff. And my starstuff chose yours.',
  },
  ch: {
    // Cinematic opening (3 text fades)
    cinematic1: '在浩瀚宇宙里，我们遇见彼此。',
    cinematic2: '彼此牵引，一起走向更远。',
    cinematic3: '走过的路，留成一条光河。',

    // Title and subtitle — the subtitle is 终幕那句 (#88): it closes the full
    // cinematic and then stays at the lower edge through free viewing.
    title: 'Mira',
    subtitle: '在宇宙的尽头，我们依然相伴。',

    // Star info cards: the first line says the relationship; the science
    // paragraph follows whole, as the second line (#89).
    miraA: '蒭藁增二 A',
    miraAFirstLine: '亮度一直在变。你看到的是这一晚。',
    miraADesc: '红巨星。太阳半径的 300 倍。每 332 天脉动一次。表面温度 3,000K。',
    phaseDaysToMax: '距下次最亮约 {n} 天',
    phaseDaysToMin: '距下次最暗约 {n} 天',
    phaseAtMaximum: '正处于最亮',
    phaseAtMinimum: '正处于最暗',
    phaseBrightening: '正在变亮',
    phaseFading: '正在变暗',
    milestoneMaximum: '本周期最亮',
    milestoneMinimum: '本周期最暗',
    miraB: '蒭藁增二 B',
    miraBFirstLine: '它还在旁边。你哪天来，都在。',
    miraBDesc: '白矮星。从伴星吸积物质。终有一天，它可能触发新星爆发。',
    tailLabel: '尾巴',
    // 尾巴信息卡的第一句（#91）：走过的路那句；科学说明整段留在第二句。
    tailFirstLine: '走过的路，留成一条光河。',
    tailDesc: '13 光年长。2007 年由 GALEX 卫星发现。人类观测到的最长的恒星尾巴。',

    // UI
    interactionHint: '拖拽旋转 · 滚轮缩放',
    interactionHintMobile: '拖拽旋转 · 双指缩放',
    // 「我自己看」(#90)：观看者用自己的话离开完整开场——不是"跳过"。按钮做成
    // 安静的细边 pill，和旁边的语言开关分得开。
    lookMyself: '我自己看',
    replayOpening: '完整开场',
    pause: '暂停',
    resume: '恢复',
    returnToView: '主视角',
    // 「更多」（#111）：手机顶栏的收纳——暂停（毕业后）、完整开场与语言收在这一个安静的词后面。
    moreMenu: '更多',
    loading: '正在点亮 Mira...',

    // 环境音（#22）：主动开启，状态如实——等待手势时绝不冒充正在播放
    ambientSound: '环境音',
    ambientTapToStart: '点按开启环境音',
    ambientStarting: '正在开启环境音…',
    ambientRetry: '重试环境音',
    // 窄屏顶栏上的三句（#151）。中文在两种顶栏上是同一句。
    ambientTapToStartCompact: '点按开启环境音',
    ambientStartingCompact: '正在开启环境音…',
    ambientRetryCompact: '重试环境音',

    // 今晚的 Mira（#23）：固定的相伴短句与如实状态——画面未恢复时绝不冒充实时截图
    tonightSave: '今晚的 Mira',
    tonightPhrase: '彼此牵引，共同前行',
    tonightAddDate: '附上日期',
    tonightAddPhrase: '附上短句',
    tonightDownload: '保存图片',
    tonightSaving: '正在保存…',
    tonightSaved: '已存好今晚的 Mira',
    tonightRetry: '重试保存',
    tonightFailed: '这次没能存下，今晚的画面还在',
    tonightSceneLost: '画面正在恢复，等它回来后再保存',
    // 双星出画（#114）：出画预览所附的说明，与回去的路。
    tonightOffscreen: '双星不在画面里',
    tonightRecapture: '回到主视角再存',
    tonightClose: '关闭',

    // 静态后备（#24）：WebGL 不可用或 context 中断。如实文案——记录的静帧绝不冒充可探索的实时画面。
    sceneUnavailableTitle: '今晚的星空暂时进不去',
    sceneUnavailableBody: '这台设备或浏览器暂时无法运行三维场景。你看到的是一张此前记录的 Mira 静帧——不是实时画面，也不能探索。',
    sceneLostTitle: '画面暂时暗了下来',
    sceneLostBody: '图形连接中断了。中断期间由一张此前记录的 Mira 静帧守着——不是实时画面，也不能探索。',
    sceneRetry: '重试',
    stillCaption: '记录的静帧 · 场景版本 {version}',

    // Closing message
    closingMessage: '我们都是星尘。而我的星尘，选择了你的。',
  },
} as const;

export type Language = keyof typeof TRANSLATIONS;
export type TranslationKey = keyof typeof TRANSLATIONS.en;
