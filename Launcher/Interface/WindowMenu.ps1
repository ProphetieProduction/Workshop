# Shared menu for desktop WPF tools.
function Resolve-GrokDesktopKey([string]$Name){
    if(!$env:GROK_UI_KEYS){return $Name}
    $code=(ConvertFrom-Json $env:GROK_UI_KEYS).$Name
    if(!$code){return $Name}
    $names=@{ShiftLeft='LeftShift';ShiftRight='RightShift';Minus='OemMinus';Equal='OemPlus';Comma='OemComma';Period='OemPeriod';Semicolon='OemSemicolon';Slash='OemQuestion';Backslash='OemPipe';Quote='OemQuotes';Backquote='OemTilde';BracketLeft='OemOpenBrackets';BracketRight='OemCloseBrackets'}
    if($names.ContainsKey($code)){return $names[$code]}
    return ($code -replace '^(Key|Arrow)','' -replace '^Digit','D')
}
function Register-GrokWindowMenu([Windows.Window]$Window){
    $Window.add_PreviewKeyDown({
        param($sender,$event)
        if($event.IsRepeat -or $event.Handled){return}
        if([Windows.Input.Keyboard]::Modifiers -band ([Windows.Input.ModifierKeys]::Control -bor [Windows.Input.ModifierKeys]::Alt)){return}
        $context=$event.Key.ToString() -eq (Resolve-GrokDesktopKey Tab)
        if(!$context -and $event.Key.ToString() -ne (Resolve-GrokDesktopKey Escape)){return}
        if($event.OriginalSource -is [Windows.Controls.TextBox] -and $event.Key -ne [Windows.Input.Key]::Escape){return}
        $event.Handled=$true
        $menu=[Windows.Window]::new()
        $menu.Owner=$sender
        $menu.Title=if($context){'Quick actions'}else{'Settings'}
        $menu.SizeToContent='WidthAndHeight'
        $menu.WindowStartupLocation='CenterOwner'
        $menu.ResizeMode='NoResize'
        $panel=[Windows.Controls.StackPanel]::new()
        $panel.Margin=20
        $menu.Content=$panel
        if($context){
            $stack=[Collections.Stack]::new()
            $stack.Push($sender)
            while($stack.Count){
                $node=$stack.Pop()
                if($node -is [Windows.Controls.Button] -and $node.IsVisible -and $node.IsEnabled -and $node.Content -is [string]){
                    $choice=[Windows.Controls.Button]::new()
                    $choice.Content=$node.Content
                    $choice.Tag=$node
                    $choice.Margin=4
                    $choice.Height=38
                    $choice.add_Click({param($button,$e)
                        $dialog=[Windows.Window]::GetWindow($button)
                        $dialog.Tag=$button.Tag
                        $dialog.DialogResult=$false
                    })
                    [void]$panel.Children.Add($choice)
                }
                foreach($child in [Windows.LogicalTreeHelper]::GetChildren($node)){
                    if($child -is [Windows.DependencyObject]){$stack.Push($child)}
                }
            }
        }
        foreach($name in 'Resume','Quit'){
            $choice=[Windows.Controls.Button]::new()
            $choice.Content=$name
            $choice.Width=220
            $choice.Height=38
            $choice.Margin=4
            $choice.IsCancel=$name -eq 'Resume'
            $choice.add_Click({param($button,$e)
                [Windows.Window]::GetWindow($button).DialogResult=($button.Content -eq 'Quit')
            })
            [void]$panel.Children.Add($choice)
        }
        if($menu.ShowDialog()){$sender.Close()}
        elseif($menu.Tag){$menu.Tag.RaiseEvent([Windows.RoutedEventArgs]::new([Windows.Controls.Button]::ClickEvent))}
    })
}
