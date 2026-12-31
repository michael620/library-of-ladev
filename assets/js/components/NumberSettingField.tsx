import { useId, useState } from 'react';
import Box from '@mui/material/Box';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import InputAdornment from '@mui/material/InputAdornment';
import { getSetting, setSetting, settingError, type NumberSetting } from '@/utils/playerShortcuts';

export interface NumberSettingFieldProps {
  setting: NumberSetting;
  label: string;
  unit: string;
}

export default function NumberSettingField({ setting, label, unit }: NumberSettingFieldProps) {
  const [text, setText] = useState(() => String(getSetting(setting)));
  const error = settingError(setting, text);
  const arrowMin = Math.ceil(setting.min / setting.arrowStep - 1e-9) * setting.arrowStep;
  const id = useId();
  return (
    <Box display="flex" alignItems="flex-start" justifyContent="space-between" sx={{ gap: 2 }}>
      <Typography component="label" htmlFor={id} variant="body2" sx={{ pt: 1 }}>
        {label}
      </Typography>
      <TextField
        id={id}
        size="small"
        type="number"
        value={text}
        error={!!error}
        helperText={error ?? undefined}
        onChange={(event) => {
          setText(event.target.value);
          if (!settingError(setting, event.target.value)) {
            setSetting(setting, Number(event.target.value));
          }
        }}
        onBlur={() => {
          if (error) setText(String(getSetting(setting)));
        }}
        sx={{ width: 110, flexShrink: 0 }}
        slotProps={{
          htmlInput: { min: arrowMin, max: setting.max, step: setting.arrowStep },
          input: { endAdornment: <InputAdornment position="end">{unit}</InputAdornment> },
        }}
      />
    </Box>
  );
}
