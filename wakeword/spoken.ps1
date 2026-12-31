# Test recordings with Windows' own voices, which are never used for training: spoken.ps1 <folder>
#   hey_*, say_*  requests for scripts/device/orivy.py       pos_*, neg_*  the phrase and look-alikes for sapitest.py
param([Parameter(Mandatory)][string]$Folder)
New-Item -ItemType Directory -Force $Folder | Out-Null
$Folder = (Resolve-Path $Folder).Path
Add-Type -AssemblyName System.Speech
$s = New-Object System.Speech.Synthesis.SpeechSynthesizer
$format = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(16000, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono)
$voices = @($s.GetInstalledVoices() | Where-Object Enabled | ForEach-Object { $_.VoiceInfo.Name })
function Save-Speech($voice, $file, $inner) {
  $s.SelectVoice($voice); $s.SetOutputToWaveFile("$Folder\$file.wav", $format)
  $s.SpeakSsml("<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='$($s.Voice.Culture.Name)'>$inner</speak>"); $s.SetOutputToNull()
}
$i = 0
foreach ($v in $voices) {
  $i++; $k = 0
  foreach ($n in 'Oh rivvy', 'Orivvy', 'Oreevy', 'Orivi', 'Or-ivvy') {
    foreach ($r in '-15%', 'default', '+20%') { $k++; Save-Speech $v "pos_v${i}_$k" "<prosody rate='$r'>Hey $n</prosody>" } # "0%" would be three times too slow
  }
  $k = 0
  foreach ($n in 'hey siri', 'hey Olivia', 'hey Oliver', 'hey Henry', 'hey Rory', 'a river', 'hey or even', 'hey everybody', 'hey honey', 'okay Google', 'hey Ivy', 'hey Audrey', 'hey Corey', 'hey very good', 'the ivory tower', 'hey worry not') { $k++; Save-Speech $v "neg_v${i}_$k" $n }
}
$english = $voices | Where-Object { $_ -match 'Zira|David|Mark|Heera|Ravi' } | Select-Object -First 1
$requests = @{ task = 'remind me to call the bank tomorrow at nine A M'; rent = 'how much is the rent for Hill Street'; invoice = 'open the Brightwell invoice'; del = 'delete the bank task'; move = 'change it to ten A M'; unremind = 'cancel the bank reminder'; yes = 'yes'; cancel = 'cancel'; thanks = 'thank you'; expense = 'I spent two hundred and fifty rupees on lunch'; open = 'open my tasks'; stop = 'stop listening' }
foreach ($k in $requests.Keys) { Save-Speech $english "say_$k" $requests[$k]; Save-Speech $english "hey_$k" "Hey Oh rivvy <break time='250ms'/> $($requests[$k])" }
$s.Dispose()
"$((Get-ChildItem $Folder).Count) recordings"
