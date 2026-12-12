; Segirt Windows x64 installer (Inno Setup 6 or 7).
; Built by scripts/build-windows.mjs.
#define AppName "Segirt"
#define AppExe "segirt.exe"
#define AppPublisher "Segirt"
#define AppUrl "https://github.com/emirhankiziloglu/segirt"
#define AppDataId "com.segirt.downloadmanager"
#define NativeHost "com.segirt.downloadmanager"

#ifndef AppVersion
  #define AppVersion "0.0.0"
#endif
#ifndef SourceExe
  #define SourceExe "..\..\src-tauri\target\release\segirt.exe"
#endif
#ifndef OutputDir
  #define OutputDir "..\..\dist"
#endif

[Setup]
; Segirt's own AppId: its uninstall entry is never shared with another program.
AppId={{1BD70A23-7629-42E8-AEB2-8CBAB426C052}
AppName={#AppName}
AppVersion={#AppVersion}
AppVerName={#AppName} {#AppVersion}
AppPublisher={#AppPublisher}
AppPublisherURL={#AppUrl}
AppSupportURL={#AppUrl}/issues
AppCopyright=© Segirt contributors
VersionInfoVersion={#AppVersion}
VersionInfoCompany={#AppPublisher}
VersionInfoDescription={#AppName} Setup
VersionInfoProductName={#AppName}
DefaultDirName={autopf}\{#AppName}
DefaultGroupName={#AppName}
DisableProgramGroupPage=yes
LicenseFile=..\..\LICENSE
OutputDir={#OutputDir}
OutputBaseFilename=Segirt-{#AppVersion}-x64-Setup
SetupIconFile=..\..\src-tauri\icons\icon.ico
UninstallDisplayIcon={app}\{#AppExe}
UninstallDisplayName={#AppName}
Compression=lzma2/ultra64
SolidCompression=yes
WizardStyle=modern
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=dialog
ShowLanguageDialog=auto
LanguageDetectionMethod=uilanguage
; Segirt is closed by StopSegirt in [Code] (in the tray it has no window Windows could close).
CloseApplications=no
RestartApplications=no
ChangesAssociations=yes
MinVersion=10.0

[Languages]
Name: "turkish"; MessagesFile: "compiler:Languages\Turkish.isl"
Name: "english"; MessagesFile: "compiler:Default.isl"

[CustomMessages]
turkish.AssocGroup=Dosya ilişkilendirmeleri:
turkish.AssocTorrent=.torrent dosyalarını Segirt ile aç
turkish.AssocMagnet=magnet: bağlantılarını Segirt ile aç
turkish.ExtensionGroup=Tarayıcı uzantısı:
turkish.ExtensionAll=Kurulumdan sonra tarayıcı uzantısı kurulum sayfalarını aç
turkish.WebView2=Microsoft Edge WebView2 Runtime kuruluyor...
turkish.ExtensionFolder=Segirt tarayıcı uzantısı klasörü
english.AssocGroup=File associations:
english.AssocTorrent=Open .torrent files with Segirt
english.AssocMagnet=Open magnet: links with Segirt
english.ExtensionGroup=Browser extension:
english.ExtensionAll=Open the browser extension setup pages after installing
english.WebView2=Installing Microsoft Edge WebView2 Runtime...
english.ExtensionFolder=Segirt browser extension folder

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"; Flags: checkedonce
Name: "torrentassoc"; Description: "{cm:AssocTorrent}"; GroupDescription: "{cm:AssocGroup}"; Flags: unchecked
Name: "magnetassoc"; Description: "{cm:AssocMagnet}"; GroupDescription: "{cm:AssocGroup}"; Flags: unchecked
Name: "extensionall"; Description: "{cm:ExtensionAll}"; GroupDescription: "{cm:ExtensionGroup}"
Name: "autostart"; Description: "{cm:AutoStartProgram,{#AppName}}"; GroupDescription: "{cm:AutoStartProgramGroupDescription}"; Flags: unchecked

[Files]
Source: "{#SourceExe}"; DestDir: "{app}"; DestName: "{#AppExe}"; Flags: ignoreversion
Source: "..\..\LICENSE"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\..\LICENSE-EXCEPTION.md"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\..\THIRD-PARTY-NOTICES.md"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\..\NOTICE-SEGIRT.md"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\..\lang\*.ini"; DestDir: "{app}\lang"; Flags: ignoreversion
Source: "..\..\extension\*"; DestDir: "{app}\browser-extension"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "..\..\extension-build\firefox\*"; DestDir: "{app}\browser-extension-firefox"; Flags: ignoreversion recursesubdirs createallsubdirs
#ifdef WebView2Bootstrapper
Source: "{#WebView2Bootstrapper}"; DestDir: "{tmp}"; DestName: "MicrosoftEdgeWebview2Setup.exe"; Flags: deleteafterinstall; Check: NeedsWebView2
#endif

[Icons]
Name: "{group}\{#AppName}"; Filename: "{app}\{#AppExe}"
Name: "{group}\{cm:ExtensionFolder}"; Filename: "{app}\browser-extension"
Name: "{group}\{cm:UninstallProgram,{#AppName}}"; Filename: "{uninstallexe}"
Name: "{autodesktop}\{#AppName}"; Filename: "{app}\{#AppExe}"; Tasks: desktopicon

[Registry]
Root: HKA; Subkey: "Software\Classes\.torrent\OpenWithProgids"; ValueType: string; ValueName: "Segirt.Torrent"; ValueData: ""; Flags: uninsdeletevalue; Tasks: torrentassoc
Root: HKA; Subkey: "Software\Classes\Segirt.Torrent"; ValueType: string; ValueName: ""; ValueData: "BitTorrent file"; Flags: uninsdeletekey; Tasks: torrentassoc
Root: HKA; Subkey: "Software\Classes\Segirt.Torrent\DefaultIcon"; ValueType: string; ValueName: ""; ValueData: "{app}\{#AppExe},0"; Tasks: torrentassoc
Root: HKA; Subkey: "Software\Classes\Segirt.Torrent\shell\open\command"; ValueType: string; ValueName: ""; ValueData: """{app}\{#AppExe}"" ""%1"""; Tasks: torrentassoc
Root: HKA; Subkey: "Software\Classes\magnet"; ValueType: string; ValueName: ""; ValueData: "URL:Magnet link"; Flags: uninsdeletekey; Tasks: magnetassoc
Root: HKA; Subkey: "Software\Classes\magnet"; ValueType: string; ValueName: "URL Protocol"; ValueData: ""; Tasks: magnetassoc
Root: HKA; Subkey: "Software\Classes\magnet\DefaultIcon"; ValueType: string; ValueName: ""; ValueData: "{app}\{#AppExe},0"; Tasks: magnetassoc
Root: HKA; Subkey: "Software\Classes\magnet\shell\open\command"; ValueType: string; ValueName: ""; ValueData: """{app}\{#AppExe}"" ""%1"""; Tasks: magnetassoc
; The start-with-Windows value and the Native Messaging keys are shared by every Segirt copy
; (per-user, all-users, portable). Uninstall removes them in [Code] only when they belong to
; this copy, so removing an old copy does not cut the remaining one off.
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueType: string; ValueName: "{#AppName}"; ValueData: """{app}\{#AppExe}"" --minimized"; Tasks: autostart

[Run]
#ifdef WebView2Bootstrapper
Filename: "{tmp}\MicrosoftEdgeWebview2Setup.exe"; Parameters: "/silent /install"; StatusMsg: "{cm:WebView2}"; Check: NeedsWebView2; Flags: waituntilterminated
#endif
Filename: "{app}\{#AppExe}"; Parameters: "--setup-extensions"; Tasks: extensionall; Flags: nowait skipifsilent runasoriginaluser
Filename: "{app}\{#AppExe}"; Description: "{cm:LaunchProgram,{#AppName}}"; Flags: nowait postinstall skipifsilent shellexec

[UninstallDelete]
Type: filesandordirs; Name: "{app}\browser-extension"
Type: filesandordirs; Name: "{app}\browser-extension-firefox"
Type: dirifempty; Name: "{app}"

[Code]
// In the tray Segirt has no window, so Windows' "close the applications" cannot reach it. Ask it
// to quit (it saves its list and stops the torrent engine), wait, and only then force it.
function SegirtRunning(): Boolean;
var
  Code: Integer;
begin
  // find.exe exits with 0 when tasklist printed the process.
  Result := Exec(ExpandConstant('{cmd}'), '/C tasklist /NH /FI "IMAGENAME eq {#AppExe}" | find /I "{#AppExe}" >NUL', '', SW_HIDE, ewWaitUntilTerminated, Code) and (Code = 0);
end;

procedure StopSegirt();
var
  Code, I: Integer;
begin
  // Ask it to quit; with no Segirt running this starts and ends at once.
  if FileExists(ExpandConstant('{app}\{#AppExe}')) then
  begin
    Log('Asking Segirt to quit');
    Exec(ExpandConstant('{app}\{#AppExe}'), '--quit', '', SW_HIDE, ewWaitUntilTerminated, Code);
  end;
  for I := 1 to 30 do
  begin
    if not SegirtRunning() then
    begin
      Log('Segirt is not running');
      break;
    end;
    Sleep(500);
  end;
  // Whatever is left (an older Segirt that does not know --quit, or a hung one) is closed by force.
  if Exec(ExpandConstant('{sys}\taskkill.exe'), '/F /IM {#AppExe}', '', SW_HIDE, ewWaitUntilTerminated, Code) and (Code = 0) then
  begin
    Log('Closed Segirt by force');
    Sleep(1000);
  end;
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  StopSegirt();
  Result := '';
end;

function InitializeUninstall(): Boolean;
begin
  StopSegirt();
  Result := True;
end;

// Whether Text names this copy's exe, as is or JSON-escaped (a manifest's "path").
function MentionsThisCopy(Text: String): Boolean;
var
  Exe, Escaped: String;
begin
  Exe := Lowercase(ExpandConstant('{app}\{#AppExe}'));
  Escaped := Exe;
  StringChangeEx(Escaped, '\', '\\', True);
  Text := Lowercase(Text);
  Result := (Pos(Exe, Text) > 0) or (Pos(Escaped, Text) > 0);
end;

// A browser's Native Messaging key belongs to this copy when the manifest it names starts this
// copy's exe. A key whose manifest is gone starts nothing and goes too.
procedure RemoveNativeHost(SubKey: String);
var
  Manifest: String;
  Content: AnsiString;
begin
  SubKey := SubKey + '\NativeMessagingHosts\{#NativeHost}';
  if not RegQueryStringValue(HKCU, SubKey, '', Manifest) then
    exit;
  if FileExists(Manifest) then
  begin
    if not LoadStringFromFile(Manifest, Content) then
      exit;
    if not MentionsThisCopy(String(Content)) then
    begin
      Log('Keeping ' + SubKey + ': it starts another Segirt copy');
      exit;
    end;
  end;
  Log('Removing ' + SubKey);
  RegDeleteKeyIncludingSubkeys(HKCU, SubKey);
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  Run: String;
begin
  if CurUninstallStep <> usUninstall then
    exit;
  if RegQueryStringValue(HKCU, 'Software\Microsoft\Windows\CurrentVersion\Run', '{#AppName}', Run) and MentionsThisCopy(Run) then
    RegDeleteValue(HKCU, 'Software\Microsoft\Windows\CurrentVersion\Run', '{#AppName}');
  RemoveNativeHost('Software\Google\Chrome');
  RemoveNativeHost('Software\Chromium');
  RemoveNativeHost('Software\Microsoft\Edge');
  RemoveNativeHost('Software\BraveSoftware\Brave-Browser');
  RemoveNativeHost('Software\Vivaldi');
  RemoveNativeHost('Software\Mozilla');
end;

const
  WebView2Key = 'Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}';

function HasWebView2(RootKey: Integer; SubKey: String): Boolean;
var
  Version: String;
begin
  Result := RegQueryStringValue(RootKey, SubKey, 'pv', Version) and (Version <> '') and (Version <> '0.0.0.0');
end;

function NeedsWebView2: Boolean;
begin
  Result := not (HasWebView2(HKLM, 'SOFTWARE\WOW6432Node\' + WebView2Key)
    or HasWebView2(HKLM, 'SOFTWARE\' + WebView2Key)
    or HasWebView2(HKCU, 'Software\' + WebView2Key));
end;
