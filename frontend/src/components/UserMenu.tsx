'use client';

import { useState } from 'react';
import { useSession, signOut } from 'next-auth/react';
import {
  IconButton,
  Menu,
  MenuItem,
  Avatar,
  Typography,
  Divider,
  Box,
} from '@mui/material';
import { useRouter } from 'next/navigation';
import { useTranslation } from '../i18n/LanguageProvider';
import { useIsAdmin } from '../lib/admin';
import { FeedbackDialog } from './FeedbackDialog';

export function UserMenu() {
  const { data: session } = useSession();
  const router = useRouter();
  const { t } = useTranslation();
  const [anchorEl, setAnchorEl] = useState<null | HTMLElement>(null);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const open = Boolean(anchorEl);
  // Asked only once the menu opens, so pages do not pay for it on every load.
  const isAdmin = useIsAdmin(open);

  const handleClick = (event: React.MouseEvent<HTMLElement>) => {
    setAnchorEl(event.currentTarget);
  };

  const handleClose = () => {
    setAnchorEl(null);
  };

  const handleSignOut = async () => {
    handleClose();
    await signOut({ callbackUrl: '/login' });
  };

  if (!session?.user) {
    return (
      <IconButton
        color="inherit"
        onClick={() => router.push('/login')}
        sx={{ ml: 1 }}
      >
        {t('common.login')}
      </IconButton>
    );
  }

  return (
    <>
      <IconButton
        onClick={handleClick}
        size="small"
        sx={{ ml: 0.5 }}
        aria-controls={open ? 'account-menu' : undefined}
        aria-haspopup="true"
        aria-expanded={open ? 'true' : undefined}
      >
        <Avatar
          src={session.user.image || undefined}
          alt={session.user.name || 'User'}
          sx={{
            width: 36,
            height: 36,
            bgcolor: 'primary.main',
            color: 'primary.contrastText',
            fontFamily: 'var(--font-headline)',
            fontWeight: 700,
          }}
        >
          {session.user.name?.charAt(0).toUpperCase()}
        </Avatar>
      </IconButton>
      <Menu
        anchorEl={anchorEl}
        id="account-menu"
        open={open}
        onClose={handleClose}
        onClick={handleClose}
        PaperProps={{
          elevation: 0,
          sx: {
            overflow: 'visible',
            filter: 'drop-shadow(0px 2px 8px rgba(0,0,0,0.32))',
            mt: 1.5,
            '& .MuiAvatar-root': {
              width: 32,
              height: 32,
              ml: -0.5,
              mr: 1,
            },
            '&:before': {
              content: '""',
              display: 'block',
              position: 'absolute',
              top: 0,
              right: 14,
              width: 10,
              height: 10,
              bgcolor: 'background.elevated',
              transform: 'translateY(-50%) rotate(45deg)',
              zIndex: 0,
            },
          },
        }}
        transformOrigin={{ horizontal: 'right', vertical: 'top' }}
        anchorOrigin={{ horizontal: 'right', vertical: 'bottom' }}
      >
        <MenuItem onClick={handleClose}>
          <Avatar src={session.user.image || undefined} />
          <Box>
            <Typography variant="body2">{session.user.name}</Typography>
            <Typography variant="caption" color="text.secondary">
              {session.user.email}
            </Typography>
          </Box>
        </MenuItem>
        <Divider />
        <MenuItem onClick={() => router.push('/settings')}>{t('settings.title')}</MenuItem>
        <MenuItem onClick={() => router.push('/features')}>{t('features.menu')}</MenuItem>
        <MenuItem onClick={() => setFeedbackOpen(true)}>{t('feedback.menu')}</MenuItem>
        {isAdmin ? (
          <MenuItem onClick={() => router.push('/admin')}>{t('admin.menu')}</MenuItem>
        ) : null}
        <MenuItem onClick={handleSignOut}>{t('common.signOut')}</MenuItem>
      </Menu>
      <FeedbackDialog open={feedbackOpen} onClose={() => setFeedbackOpen(false)} />
    </>
  );
}

