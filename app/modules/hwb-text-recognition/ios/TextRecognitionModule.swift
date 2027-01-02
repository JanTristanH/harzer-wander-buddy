import CoreImage
import ExpoModulesCore
import Vision

// Reads text with Apple Vision. The photo never leaves the device.
public final class TextRecognitionModule: Module {
  public func definition() -> ModuleDefinition {
    Name("HwbTextRecognition")

    // Lines of a photo after `turns` clockwise quarter turns. Boxes are fractions of the turned
    // photo, measured from its top left corner.
    AsyncFunction("recognize") { (url: URL, turns: Int) -> [[String: Any]] in
      guard let photo = CIImage(contentsOf: url, options: [.applyOrientationProperty: true]) else {
        throw Exception(name: "ERR_PHOTO", description: "The photo could not be read")
      }
      let orientations: [CGImagePropertyOrientation] = [.up, .right, .down, .left]
      let request = VNRecognizeTextRequest()
      request.recognitionLevel = .accurate
      request.recognitionLanguages = ["de-DE"]
      // Dates are no words; correcting them would only invent digits.
      request.usesLanguageCorrection = false
      try VNImageRequestHandler(ciImage: photo.oriented(orientations[((turns % 4) + 4) % 4])).perform([request])
      return (request.results ?? []).compactMap { line in
        guard let text = line.topCandidates(1).first?.string else { return nil }
        let box = line.boundingBox
        return ["text": text, "x": box.minX, "y": 1 - box.maxY, "width": box.width, "height": box.height]
      }
    }
  }
}
