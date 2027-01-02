Pod::Spec.new do |s|
  s.name = 'HwbTextRecognition'
  s.version = '1.0.0'
  s.summary = 'On-device text recognition for Harzer Wander Buddy'
  s.homepage = 'https://harzer-wander-buddy.de'
  s.author = 'Nordpfad Solutions'
  s.license = { :type => 'Proprietary' }
  s.source = { :git => 'https://github.com/JanTristanH/harzer-wander-buddy.git' }
  s.platform = :ios, '16.4'
  s.swift_version = '5.9'
  s.source_files = '*.swift'
  s.dependency 'ExpoModulesCore'
  s.frameworks = 'Vision'
end
