import Foundation
import Vision
import AppKit

// OCR with layout: each recognised line as "file<TAB>x<TAB>y<TAB>w<TAB>h<TAB>text" (normalised, y from the top).
let args = Array(CommandLine.arguments.dropFirst())
for path in args {
    let name = URL(fileURLWithPath: path).lastPathComponent
    guard let img = NSImage(contentsOfFile: path), let cg = img.cgImage(forProposedRect: nil, context: nil, hints: nil) else { continue }
    let req = VNRecognizeTextRequest()
    req.recognitionLevel = .accurate
    req.recognitionLanguages = ["zh-Hans", "en-US"]
    req.usesLanguageCorrection = true
    let handler = VNImageRequestHandler(cgImage: cg, options: [:])
    guard (try? handler.perform([req])) != nil else { continue }
    for obs in (req.results ?? []) {
        guard let t = obs.topCandidates(1).first?.string else { continue }
        let b = obs.boundingBox
        let x = b.origin.x
        let y = 1 - (b.origin.y + b.height)
        let w = b.width
        let h = b.height
        print("\(name)\t\(String(format: "%.3f", x))\t\(String(format: "%.3f", y))\t\(String(format: "%.3f", w))\t\(String(format: "%.3f", h))\t\(t)")
    }
}
