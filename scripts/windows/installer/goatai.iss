; Instalador do Goatai para Windows (Inno Setup 6).
;
; Gerado por scripts\windows\build-installer.ps1, que prepara a pasta de
; trabalho (staging) e passa as definições abaixo para o ISCC:
;   /DAppVersion=0.7.3  /DStaging=<pasta>  /DOutputDir=<pasta>
;
; Staging:
;   app\        pacote portátil (chrome.exe, extensões atualizadas, etc.)
;   pyroot\     python.exe (pythonw renomeado, sem console), python314.dll,
;               python314._pth: vão para a pasta do chrome.exe, onde o
;               Goatai procura o "python" da ponte do painel Android
;   python\     Python embutido completo (com console, para o passo do SDK)
;   tools\      android_setup.py
;   welcome\    guia de boas-vindas (index.html + goatai.png)
;   android-sdk-license.txt   texto oficial da licença do Android SDK

#ifndef AppVersion
  #error "Defina /DAppVersion"
#endif
#ifndef Staging
  #error "Defina /DStaging"
#endif
#ifndef OutputDir
  #define OutputDir "."
#endif

#define AppName "Goatai"
; Aspas simples no ISPP: os "" (aspas escapadas do Inno) chegam intactos.
#define ChromeArgs '--user-data-dir=""{localappdata}\Goatai\profile"" --load-extension=""{app}\extensions\goatai_ai,{app}\extensions\goatai_android,{localappdata}\Goatai\extensions\ublock_origin_lite"" --disable-field-trial-config --silent-debugger-extension-api --no-first-run --no-default-browser-check'

[Setup]
AppId={{6F2A8C1E-4B7D-4E5A-9C3F-60A7D1E2B9C4}
AppName={#AppName}
AppVersion={#AppVersion}
AppVerName={#AppName} {#AppVersion}
AppPublisher=Goatai
DefaultDirName={autopf}\Goatai
; O ID da extensão Goatai IA depende do caminho: mantém a pasta fixa.
DisableDirPage=yes
DefaultGroupName={#AppName}
DisableProgramGroupPage=yes
OutputDir={#OutputDir}
OutputBaseFilename=Goatai-{#AppVersion}-setup
SetupIconFile={#Staging}\app\Goatai.ico
UninstallDisplayIcon={app}\Goatai.ico
UninstallDisplayName={#AppName}
; ultra64 + várias threads estoura a memória do ISCC (32 bits); o compressor
; roda num processo separado de 64 bits.
Compression=lzma2/max
SolidCompression=yes
LZMAUseSeparateProcess=yes
LZMANumBlockThreads=2
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
PrivilegesRequired=admin
MinVersion=10.0.17763
WizardStyle=modern
ChangesEnvironment=yes
ChangesAssociations=yes
CloseApplications=yes
RestartApplications=no

[Languages]
Name: "pt"; MessagesFile: "compiler:Languages\BrazilianPortuguese.isl"

[CustomMessages]
pt.TaskAndroid=Preparar o Android: adb, emulador e o aparelho "Goatai Phone" (download de ~2,1 GB do Google)
pt.TaskWhpx=Ativar a Plataforma do Hipervisor do Windows (necessária para o emulador; pede reinicialização)
pt.TaskDesktop=Criar atalho na área de trabalho
pt.GroupAndroid=Android:
pt.GroupOther=Atalhos:
pt.LicenseTitle=Licença do Android SDK
pt.LicenseSubtitle=O adb, o emulador e a imagem do Android são baixados do Google e seguem esta licença.
pt.LicenseAccept=Li e aceito os termos da licença do Android SDK
pt.LicenseRequired=Para preparar o Android é preciso aceitar a licença. Aceite ou volte e desmarque a opção "Preparar o Android".
pt.StatusAndroid=Preparando o Android (download e extração, acompanhe na janela de console)…
pt.StatusWhpx=Ativando a Plataforma do Hipervisor do Windows…
pt.OpenGuide=Abrir o Goatai com o guia de boas-vindas
pt.GuideName=Guia do Goatai
pt.PrepareAndroidName=Preparar Android (Goatai)

[Tasks]
Name: "android"; Description: "{cm:TaskAndroid}"; GroupDescription: "{cm:GroupAndroid}"
Name: "whpx"; Description: "{cm:TaskWhpx}"; GroupDescription: "{cm:GroupAndroid}"; Check: not HypervisorPlatformEnabled
Name: "desktopicon"; Description: "{cm:TaskDesktop}"; GroupDescription: "{cm:GroupOther}"

[Files]
Source: "{#Staging}\app\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "{#Staging}\pyroot\*"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#Staging}\python\*"; DestDir: "{app}\python"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "{#Staging}\tools\*"; DestDir: "{app}\tools"; Flags: ignoreversion
Source: "{#Staging}\welcome\*"; DestDir: "{app}\welcome"; Flags: ignoreversion
Source: "{#Staging}\android-sdk-license.txt"; Flags: dontcopy
; uBO Lite na pasta do usuário: o Chrome precisa escrever em <extensão>\_metadata
; (rulesets indexados) e apaga essa pasta a cada carregamento; em Program Files
; isso falha com "ublock-filters.json: Internal error while parsing rules".
Source: "{#Staging}\userext\*"; DestDir: "{localappdata}\Goatai\extensions"; Flags: ignoreversion recursesubdirs createallsubdirs

[InstallDelete]
Type: filesandordirs; Name: "{app}\extensions\ublock_origin_lite"
Type: filesandordirs; Name: "{localappdata}\Goatai\extensions\ublock_origin_lite"

[Registry]
; Registro como navegador (Configurações > Aplicativos padrão). Por usuário
; (HKCU), como o perfil e o uBO Lite: o comando usa caminhos do %LOCALAPPDATA%.
; ProgID usado para http/https e arquivos .html etc.
Root: HKCU; Subkey: "Software\Classes\GoataiHTML"; ValueType: string; ValueName: ""; ValueData: "Goatai HTML Document"; Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\Classes\GoataiHTML\Application"; ValueType: string; ValueName: "ApplicationName"; ValueData: "Goatai"
Root: HKCU; Subkey: "Software\Classes\GoataiHTML\Application"; ValueType: string; ValueName: "ApplicationIcon"; ValueData: "{app}\Goatai.ico"
Root: HKCU; Subkey: "Software\Classes\GoataiHTML\Application"; ValueType: string; ValueName: "ApplicationDescription"; ValueData: "Navegador Goatai"
Root: HKCU; Subkey: "Software\Classes\GoataiHTML\Application"; ValueType: string; ValueName: "ApplicationCompany"; ValueData: "Goatai"
Root: HKCU; Subkey: "Software\Classes\GoataiHTML\DefaultIcon"; ValueType: string; ValueName: ""; ValueData: "{app}\Goatai.ico"
Root: HKCU; Subkey: "Software\Classes\GoataiHTML\shell\open\command"; ValueType: string; ValueName: ""; ValueData: """{app}\chrome.exe"" {#ChromeArgs} --single-argument %1"
; Cliente de internet + Capabilities (o que aparece em Aplicativos padrão).
Root: HKCU; Subkey: "Software\Clients\StartMenuInternet\Goatai"; ValueType: string; ValueName: ""; ValueData: "Goatai"; Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\Clients\StartMenuInternet\Goatai\DefaultIcon"; ValueType: string; ValueName: ""; ValueData: "{app}\Goatai.ico"
Root: HKCU; Subkey: "Software\Clients\StartMenuInternet\Goatai\shell\open\command"; ValueType: string; ValueName: ""; ValueData: """{app}\chrome.exe"" {#ChromeArgs}"
Root: HKCU; Subkey: "Software\Clients\StartMenuInternet\Goatai\Capabilities"; ValueType: string; ValueName: "ApplicationName"; ValueData: "Goatai"
Root: HKCU; Subkey: "Software\Clients\StartMenuInternet\Goatai\Capabilities"; ValueType: string; ValueName: "ApplicationIcon"; ValueData: "{app}\Goatai.ico"
Root: HKCU; Subkey: "Software\Clients\StartMenuInternet\Goatai\Capabilities"; ValueType: string; ValueName: "ApplicationDescription"; ValueData: "Navegador Goatai"
Root: HKCU; Subkey: "Software\Clients\StartMenuInternet\Goatai\Capabilities\Startmenu"; ValueType: string; ValueName: "StartMenuInternet"; ValueData: "Goatai"
Root: HKCU; Subkey: "Software\Clients\StartMenuInternet\Goatai\Capabilities\FileAssociations"; ValueType: string; ValueName: ".htm"; ValueData: "GoataiHTML"
Root: HKCU; Subkey: "Software\Classes\.htm\OpenWithProgids"; ValueType: string; ValueName: "GoataiHTML"; ValueData: ""; Flags: uninsdeletevalue
Root: HKCU; Subkey: "Software\Clients\StartMenuInternet\Goatai\Capabilities\FileAssociations"; ValueType: string; ValueName: ".html"; ValueData: "GoataiHTML"
Root: HKCU; Subkey: "Software\Classes\.html\OpenWithProgids"; ValueType: string; ValueName: "GoataiHTML"; ValueData: ""; Flags: uninsdeletevalue
Root: HKCU; Subkey: "Software\Clients\StartMenuInternet\Goatai\Capabilities\FileAssociations"; ValueType: string; ValueName: ".shtml"; ValueData: "GoataiHTML"
Root: HKCU; Subkey: "Software\Classes\.shtml\OpenWithProgids"; ValueType: string; ValueName: "GoataiHTML"; ValueData: ""; Flags: uninsdeletevalue
Root: HKCU; Subkey: "Software\Clients\StartMenuInternet\Goatai\Capabilities\FileAssociations"; ValueType: string; ValueName: ".svg"; ValueData: "GoataiHTML"
Root: HKCU; Subkey: "Software\Classes\.svg\OpenWithProgids"; ValueType: string; ValueName: "GoataiHTML"; ValueData: ""; Flags: uninsdeletevalue
Root: HKCU; Subkey: "Software\Clients\StartMenuInternet\Goatai\Capabilities\FileAssociations"; ValueType: string; ValueName: ".webp"; ValueData: "GoataiHTML"
Root: HKCU; Subkey: "Software\Classes\.webp\OpenWithProgids"; ValueType: string; ValueName: "GoataiHTML"; ValueData: ""; Flags: uninsdeletevalue
Root: HKCU; Subkey: "Software\Clients\StartMenuInternet\Goatai\Capabilities\FileAssociations"; ValueType: string; ValueName: ".xht"; ValueData: "GoataiHTML"
Root: HKCU; Subkey: "Software\Classes\.xht\OpenWithProgids"; ValueType: string; ValueName: "GoataiHTML"; ValueData: ""; Flags: uninsdeletevalue
Root: HKCU; Subkey: "Software\Clients\StartMenuInternet\Goatai\Capabilities\FileAssociations"; ValueType: string; ValueName: ".xhtml"; ValueData: "GoataiHTML"
Root: HKCU; Subkey: "Software\Classes\.xhtml\OpenWithProgids"; ValueType: string; ValueName: "GoataiHTML"; ValueData: ""; Flags: uninsdeletevalue
Root: HKCU; Subkey: "Software\Clients\StartMenuInternet\Goatai\Capabilities\FileAssociations"; ValueType: string; ValueName: ".pdf"; ValueData: "GoataiHTML"
Root: HKCU; Subkey: "Software\Classes\.pdf\OpenWithProgids"; ValueType: string; ValueName: "GoataiHTML"; ValueData: ""; Flags: uninsdeletevalue
Root: HKCU; Subkey: "Software\Clients\StartMenuInternet\Goatai\Capabilities\URLAssociations"; ValueType: string; ValueName: "http"; ValueData: "GoataiHTML"
Root: HKCU; Subkey: "Software\Clients\StartMenuInternet\Goatai\Capabilities\URLAssociations"; ValueType: string; ValueName: "https"; ValueData: "GoataiHTML"
Root: HKCU; Subkey: "Software\RegisteredApplications"; ValueType: string; ValueName: "Goatai"; ValueData: "Software\Clients\StartMenuInternet\Goatai\Capabilities"; Flags: uninsdeletevalue

[Icons]
; Atalhos do usuário que instalou: o perfil fica em %LOCALAPPDATA% dele.
Name: "{userprograms}\Goatai\Goatai"; Filename: "{app}\chrome.exe"; Parameters: "{#ChromeArgs}"; WorkingDir: "{app}"; IconFilename: "{app}\Goatai.ico"
Name: "{userprograms}\Goatai\{cm:GuideName}"; Filename: "{app}\welcome\index.html"
Name: "{userprograms}\Goatai\{cm:PrepareAndroidName}"; Filename: "{app}\python\python.exe"; Parameters: """{app}\tools\android_setup.py"" --sdk ""{localappdata}\Android\Sdk"" --accept-license --first-boot --pause-on-error"; WorkingDir: "{app}"; IconFilename: "{app}\Goatai.ico"
Name: "{userdesktop}\Goatai"; Filename: "{app}\chrome.exe"; Parameters: "{#ChromeArgs}"; WorkingDir: "{app}"; IconFilename: "{app}\Goatai.ico"; Tasks: desktopicon

[Run]
Filename: "{sys}\WindowsPowerShell\v1.0\powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -Command ""$r = Enable-WindowsOptionalFeature -Online -FeatureName HypervisorPlatform -All -NoRestart; if ($r.RestartNeeded) {{ exit 3010 }"""; StatusMsg: "{cm:StatusWhpx}"; Flags: runhidden waituntilterminated; Tasks: whpx; AfterInstall: MarkWhpxEnabled
Filename: "{app}\python\python.exe"; Parameters: """{app}\tools\android_setup.py"" --sdk ""{localappdata}\Android\Sdk"" --accept-license {code:PauseArg} {code:FirstBootArg}"; WorkingDir: "{app}"; StatusMsg: "{cm:StatusAndroid}"; Flags: waituntilterminated; Tasks: android; Check: AndroidLicenseAccepted
Filename: "{app}\chrome.exe"; Parameters: "{#ChromeArgs} ""{app}\welcome\index.html"""; WorkingDir: "{app}"; Description: "{cm:OpenGuide}"; Flags: postinstall nowait skipifsilent runasoriginaluser

[UninstallDelete]
; Caches do Python criados em uso (o perfil e o Android SDK do usuário ficam).
Type: filesandordirs; Name: "{app}\python\__pycache__"
Type: filesandordirs; Name: "{app}\tools\__pycache__"
Type: filesandordirs; Name: "{localappdata}\Goatai\extensions\ublock_origin_lite"

[Code]
var
  LicensePage: TOutputMsgMemoWizardPage;
  LicenseAccept: TNewCheckBox;
  HypervisorChecked, HypervisorWasEnabled, WhpxJustEnabled: Boolean;

function HypervisorPlatformEnabled: Boolean;
var
  ResultCode: Integer;
  OutFile: String;
  Lines: TArrayOfString;
begin
  if not HypervisorChecked then begin
    HypervisorChecked := True;
    HypervisorWasEnabled := False;
    OutFile := ExpandConstant('{tmp}\goatai-whpx.txt');
    if Exec(ExpandConstant('{sys}\WindowsPowerShell\v1.0\powershell.exe'),
        '-NoProfile -ExecutionPolicy Bypass -Command "(Get-WindowsOptionalFeature -Online -FeatureName HypervisorPlatform).State | Out-File -Encoding ascii ''' + OutFile + '''"',
        '', SW_HIDE, ewWaitUntilTerminated, ResultCode) then
      if LoadStringsFromFile(OutFile, Lines) and (GetArrayLength(Lines) > 0) then
        HypervisorWasEnabled := (Trim(Lines[0]) = 'Enabled');
  end;
  Result := HypervisorWasEnabled;
end;

procedure MarkWhpxEnabled;
begin
  WhpxJustEnabled := True;
end;

{ O primeiro boot do emulador só funciona se a aceleração já estiver ativa
  (sem reinicialização pendente). }
function FirstBootArg(Param: String): String;
begin
  if HypervisorPlatformEnabled and not WhpxJustEnabled then
    Result := '--first-boot'
  else
    Result := '';
end;

{ Instalação silenciosa não mostra a página da licença: o Android só é
  preparado com /ACCEPTSDKLICENSE na linha de comando. }
function AndroidLicenseAccepted: Boolean;
begin
  if WizardSilent then
    Result := ExpandConstant('{param:ACCEPTSDKLICENSE|no}') <> 'no'
  else
    Result := LicenseAccept.Checked;
  if not Result then
    Log('Android: licença do SDK não aceita; preparação do Android pulada.');
end;

function PauseArg(Param: String): String;
begin
  if WizardSilent then
    Result := ''
  else
    Result := '--pause-on-error';
end;

function NeedRestart: Boolean;
begin
  Result := WhpxJustEnabled;
end;

procedure LicenseAcceptClick(Sender: TObject);
begin
  WizardForm.NextButton.Enabled := LicenseAccept.Checked;
end;

procedure InitializeWizard;
var
  LicenseText: AnsiString;
begin
  ExtractTemporaryFile('android-sdk-license.txt');
  LoadStringFromFile(ExpandConstant('{tmp}\android-sdk-license.txt'), LicenseText);
  LicensePage := CreateOutputMsgMemoPage(wpSelectTasks,
    CustomMessage('LicenseTitle'), CustomMessage('LicenseSubtitle'), '', String(LicenseText));
  LicensePage.RichEditViewer.Height := LicensePage.SurfaceHeight - ScaleY(32);
  LicenseAccept := TNewCheckBox.Create(LicensePage);
  LicenseAccept.Parent := LicensePage.Surface;
  LicenseAccept.Top := LicensePage.SurfaceHeight - ScaleY(22);
  LicenseAccept.Width := LicensePage.SurfaceWidth;
  LicenseAccept.Caption := CustomMessage('LicenseAccept');
  LicenseAccept.OnClick := @LicenseAcceptClick;
end;

function ShouldSkipPage(PageID: Integer): Boolean;
begin
  { Silenciosa: a aceitação vem do /ACCEPTSDKLICENSE (AndroidLicenseAccepted). }
  Result := (PageID = LicensePage.ID) and (WizardSilent or not WizardIsTaskSelected('android'));
end;

procedure CurPageChanged(CurPageID: Integer);
begin
  if CurPageID = LicensePage.ID then
    WizardForm.NextButton.Enabled := LicenseAccept.Checked;
end;

function NextButtonClick(CurPageID: Integer): Boolean;
begin
  Result := True;
  if (CurPageID = LicensePage.ID) and not WizardSilent and not LicenseAccept.Checked then begin
    MsgBox(CustomMessage('LicenseRequired'), mbInformation, MB_OK);
    Result := False;
  end;
end;
