export const MAC = /Mac/.test(navigator.platform)
/** the same key as it is called on this computer */
export const keys = (s: string) => (MAC ? s : s.replace(/⇧/g, 'Shift+').replace(/⌘/g, 'Ctrl+').replace(/⌥/g, 'Alt+').replace(/Shift\+Ctrl\+/g, 'Ctrl+Shift+').replace(/Alt\+Shift\+/g, 'Shift+Alt+'))

/** every key, as 剪映 has them, in the order its own list shows them */
export const SHORTCUTS: [string, [string, string][]][] = [
  [
    '播放',
    [
      ['空格', '播放 / 暂停'],
      ['J / K / L', '倒着播（多按几下更快）/ 停 / 播放'],
      ['← →', '上一格 / 下一格'],
      ['⇧← ⇧→', '后退 / 前进一秒'],
      ['↑ ↓', '上一个 / 下一个剪接点'],
      ['Home / End', '跳到开头 / 结尾'],
      ['⇧M / ⌥⇧M', '下一个 / 上一个备注'],
      ['⇧⌘F', '画面全屏（Esc 退出）'],
    ],
  ],
  [
    '剪辑',
    [
      ['⌘B', '在播放头分割'],
      ['⇧⌘B', '所有轨道一起在播放头分割'],
      ['Q / W', '向左裁剪 / 向右裁剪'],
      ['A', '选择模式'],
      ['B', '分割模式：点到哪里切到哪里（按住 ⇧ 切所有轨道）'],
      ['Delete', '删除选中的'],
      ['V', '停用 / 启用选中的片段'],
      ['⇧⌘S', '分离声音到音轨'],
      ['⌘R', '打开变速'],
      ['⌘. / ⌘,', '音量大 1 dB / 小 1 dB'],
      ['M', '在播放头加备注'],
    ],
  ],
  [
    '选择与编辑',
    [
      ['⌘Z / ⇧⌘Z', '撤销 / 重做'],
      ['⌘X ⌘C ⌘V', '剪切、复制、粘贴'],
      ['⌘D', '再来一份'],
      ['⌘A', '全选'],
      ['[ / ]', '选中播放头左边 / 右边的全部'],
      ['Esc', '取消选中'],
    ],
  ],
  [
    '时间轴',
    [
      ['S', '预览轴：鼠标划过时间轴就看到那一格'],
      ['N', '自动吸附'],
      ['⌘+ / ⌘−', '时间轴放大 / 缩小'],
      ['⇧Z', '整条片放进画面'],
    ],
  ],
  [
    '其他',
    [
      ['⌘I', '导入'],
      ['⌘E', '导出'],
      ['⌘S', '马上存档'],
      ['⌘/', '打开快捷键表'],
    ],
  ],
]
