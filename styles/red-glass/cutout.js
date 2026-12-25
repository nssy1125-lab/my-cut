// 把人（和他拿着的、骑着的东西）从画面里拿出来。只用 macOS 自己有的功能，不上网，不用另外装。
// osascript -l JavaScript cutout.js 清单.txt   清单一行一个：原图<Tab>输出
ObjC.import('Foundation'); ObjC.import('CoreGraphics'); ObjC.import('Quartz'); ObjC.import('Vision'); ObjC.import('CoreImage'); ObjC.import('CoreVideo')
function run(argv) {
  const list = ObjC.unwrap($.NSString.stringWithContentsOfFileEncodingError(argv[0], $.NSUTF8StringEncoding, null)).split('\n').filter(Boolean).map((l) => l.split('\t'))
  const ctx = $.CIContext.context
  const rgb = $.CGColorSpaceCreateWithName($.kCGColorSpaceSRGB)
  const none = $.NSDictionary.dictionary
  const out = []
  const ask = (h, r) => (h.performRequestsError($.NSArray.arrayWithObject(r), Ref()) && r.results.count ? r.results.objectAtIndex(0) : null)
  const filter = (name, img, o) => { const f = $.CIFilter.filterWithName(name); f.setValueForKey(img, 'inputImage'); for (const k in o) f.setValueForKey(o[k], k); return f.outputImage }
  for (const [src, dst] of list) {
    const url = $.NSURL.fileURLWithPath(src)
    const im = $.CIImage.imageWithContentsOfURL(url)
    const h = $.VNImageRequestHandler.alloc.initWithURLOptions(url, none)
    let pb = null
    let how = 'thing'
    try {
      const o = ask(h, $.VNGenerateForegroundInstanceMaskRequest.alloc.init) // macOS 14 起
      if (o) pb = o.generateScaledMaskForImageForInstancesFromRequestHandlerError(o.allInstances, h, Ref())
    } catch (e) {}
    if (!pb) {
      const r = $.VNGeneratePersonSegmentationRequest.alloc.init
      r.qualityLevel = 0
      const o = ask(h, r)
      if (o) { pb = o.pixelBuffer; how = 'person' }
    }
    const W = im.extent.size.width
    const H = im.extent.size.height
    if (!pb) { out.push(`${dst}\tnone\t0\t0`); continue }
    let m = $.CIImage.imageWithCVPixelBuffer(pb)
    m = m.imageByApplyingTransform($.CGAffineTransformMakeScale(W / m.extent.size.width, H / m.extent.size.height))
    // 边缘收一点点，再柔一点点
    m = filter('CIGaussianBlur', m.imageByClampingToExtent, { inputRadius: 0.9 }).imageByCroppingToRect(im.extent)
    const v = (a, b, c, d) => $.CIVector.vectorWithXYZW(a, b, c, d)
    m = filter('CIColorMatrix', m, { inputRVector: v(1.3, 0, 0, 0), inputGVector: v(1.3, 0, 0, 0), inputBVector: v(1.3, 0, 0, 0), inputBiasVector: v(-0.22, -0.22, -0.22, 0) })
    m = filter('CIColorClamp', m, {})
    const cut = filter('CIBlendWithMask', im, { inputMaskImage: m, inputBackgroundImage: $.CIImage.emptyImage }).imageByCroppingToRect(im.extent)
    ctx.writePNGRepresentationOfImageToURLFormatColorSpaceOptionsError(cut, $.NSURL.fileURLWithPath(dst), $.kCIFormatRGBA8, rgb, none, Ref())
    out.push(`${dst}\t${how}`)
  }
  return out.join('\n')
}
