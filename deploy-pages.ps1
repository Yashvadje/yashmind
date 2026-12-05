# Builds YashMind and publishes it to the gh-pages branch of your GitHub fork.
# Needs a git remote called "yashmind".
$ErrorActionPreference = "Stop"
$root = $PSScriptRoot

$url = git -C $root remote get-url yashmind
if ($LASTEXITCODE) { throw "Add the 'yashmind' remote first." }
$name = git -C $root config user.name
$email = git -C $root config user.email

$env:BASE_PATH = "/yashmind/"
$env:NODE_OPTIONS = "--max-old-space-size=4096"
Push-Location "$root\excalidraw-app"
try {
  corepack pnpm build:app:docker
  if ($LASTEXITCODE) { throw "Build failed." }
} finally {
  Pop-Location
  Remove-Item Env:BASE_PATH
}

# publish the build folder as a single fresh commit
$build = "$root\excalidraw-app\build"
New-Item -ItemType File "$build\.nojekyll" -Force | Out-Null
$temp = Join-Path $env:TEMP "yashmind-pages-$(Get-Random).git"
git init -q --bare $temp
$git = @("--git-dir=$temp", "--work-tree=$build", "-c", "user.name=$name", "-c", "user.email=$email", "-c", "core.autocrlf=false")
git @git add -A
git @git commit -q -m "Publish YashMind"
if ($LASTEXITCODE) { throw "Commit failed." }
git @git push -f $url HEAD:gh-pages
if ($LASTEXITCODE) { throw "Push failed." }
Remove-Item -Recurse -Force $temp
Write-Host "Published. GitHub Pages updates in a minute or two."
