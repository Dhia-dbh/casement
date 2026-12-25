cask "casement" do
  arch arm: "arm64", intel: "x64"

  version "1.0.1"
  sha256 arm:   "1b5fd3e5a92282adf2973d14e688130b3c6e98eb05ec835d7f949927aa3b6cd2",
         intel: "6bf8b41d457ba3f573125cad50389839cb5214f9ddd1d5ec50a979d1e90718f7"

  url "https://github.com/Dhia-dbh/casement/releases/download/v#{version}/Casement-#{version}-mac-#{arch}.dmg"
  name "Casement"
  desc "Turn websites into desktop apps that share one self-updating browser engine"
  homepage "https://github.com/Dhia-dbh/casement"

  support = "#{Dir.home}/Library/Application Support/casement"

  # Casement lives in the user's Library, where its engine can update itself.
  installer script: {
    executable: "/usr/bin/env",
    args:       ["CASEMENT_UNATTENDED=1", "/bin/bash", "#{staged_path}/Install Casement.app/Contents/MacOS/install"],
  }

  # Homebrew marks what it downloads as quarantined, and macOS would then hold back the
  # engine when an app's launcher opens it.
  preflight_steps do
    run "/usr/bin/xattr", args: ["-dr", "com.apple.quarantine", "{{staged_path}}"]
  end

  uninstall quit:   "app.casement.Casement",
            script: {
              executable:   "#{support}/current/Electron.app/Contents/MacOS/Electron",
              args:         ["#{support}/app", "--casement-uninstall"],
              must_succeed: false,
            },
            delete: [
              "#{support}/app",
              "#{support}/current",
              "#{support}/runtimes",
            ]

  zap trash: support
end
