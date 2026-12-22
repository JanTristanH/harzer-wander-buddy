Pod::Spec.new do |s|
  s.name = 'HwbGoogleSignIn'
  s.version = '1.0.0'
  s.summary = 'Google ID tokens for Harzer Wander Buddy'
  s.homepage = 'https://harzer-wander-buddy.de'
  s.author = 'Nordpfad Solutions'
  s.license = { :type => 'Proprietary' }
  s.source = { :git => 'https://github.com/JanTristanH/harzer-wander-buddy.git' }
  s.platform = :ios, '15.1'
  s.swift_version = '5.9'
  s.static_framework = true
  s.source_files = '*.swift'
  s.dependency 'ExpoModulesCore'
  s.dependency 'GoogleSignIn', '~> 9.1'
end
