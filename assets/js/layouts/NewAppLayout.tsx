import { useState, useMemo, useEffect, type ReactNode } from 'react';
import { ThemeProvider, createTheme, styled } from '@mui/material/styles';
import Box from '@mui/material/Box';
import useMediaQuery from '@mui/material/useMediaQuery';
import Divider from '@mui/material/Divider';
import CssBaseline from '@mui/material/CssBaseline';
import Toolbar from '@mui/material/Toolbar';
import Typography from '@mui/material/Typography';
import AppBar from '@mui/material/AppBar';
import HomeIcon from '@mui/icons-material/Home';
import MenuIcon from '@mui/icons-material/Menu';
import SearchIcon from '@mui/icons-material/Search';
import BookmarkIcon from '@mui/icons-material/Bookmark';
import HistoryIcon from '@mui/icons-material/History';
import ApiIcon from '@mui/icons-material/Api';
import HelpIcon from '@mui/icons-material/Help';
import InfoIcon from '@mui/icons-material/Info';
import IconButton from '@mui/material/IconButton';
import { Link as InertiaLink, router } from '@inertiajs/react';
import Link from '@mui/material/Link';
import { LocalizationProvider } from '@mui/x-date-pickers/LocalizationProvider';
import { AdapterDayjs } from '@mui/x-date-pickers/AdapterDayjs';
import AboutDialog, { type AboutTab } from '@/components/AboutDialog';
import HelpDialog from '@/components/HelpDialog';
import NavDrawer, { type NavItem } from '@/components/NavDrawer';

const Offset = styled('div')(({ theme }) => theme.mixins.toolbar);

const HELP_HASH = '#help';
const ABOUT_HASH = '#about';
const ABOUT_CREDITS_HASH = '#about-credits'; // opens About on the Credits tab (VOD channels)

export interface NewAppLayoutProps {
  children: ReactNode;
}

export default function NewAppLayout({ children }: NewAppLayoutProps) {
  const prefersDarkMode = useMediaQuery('(prefers-color-scheme: dark)');
  const [isDarkMode] = useState<boolean>(prefersDarkMode ? true : false);
  const [aboutDialogOpen, setAboutDialogOpen] = useState<boolean>(false);
  const [aboutTab, setAboutTab] = useState<AboutTab>(0);
  const [navOpen, setNavOpen] = useState<boolean>(false);
  const [helpDialogOpen, setHelpDialogOpen] = useState<boolean>(false);

  useEffect(() => {
    const openFromHash = () => {
      if (window.location.hash === HELP_HASH) setHelpDialogOpen(true);
      const aboutTabs: Record<string, AboutTab> = { [ABOUT_HASH]: 0, [ABOUT_CREDITS_HASH]: 1 };
      const tab = aboutTabs[window.location.hash];
      if (tab !== undefined) {
        setAboutTab(tab);
        setAboutDialogOpen(true);
      }
    };
    openFromHash();
    window.addEventListener('hashchange', openFromHash);
    return () => window.removeEventListener('hashchange', openFromHash);
  }, []);

  // Drop `#help` / `#about` on close, so the same link can open the dialog again.
  const clearHash = (hash: string) => {
    if (window.location.hash === hash) {
      window.history.replaceState(
        window.history.state,
        '',
        window.location.pathname + window.location.search
      );
    }
  };
  const closeHelpDialog = () => {
    setHelpDialogOpen(false);
    clearHash(HELP_HASH);
  };
  const closeAboutDialog = () => {
    setAboutDialogOpen(false);
    clearHash(ABOUT_HASH);
    clearHash(ABOUT_CREDITS_HASH);
  };
  const theme = useMemo(
    () =>
      createTheme({
        palette: {
          mode: isDarkMode ? 'dark' : 'light',
        },
      }),
    [isDarkMode]
  );

  const onClickHome = (e: React.MouseEvent) => {
    e.preventDefault();
    router.visit('/');
  };

  const navItems: NavItem[] = [
    { label: 'Home', icon: <HomeIcon />, href: '/' },
    { label: 'Search', icon: <SearchIcon />, href: '/search' },
    { label: 'Bookmarks', icon: <BookmarkIcon />, href: '/bookmarks' },
    { label: 'History', icon: <HistoryIcon />, href: '/history' },
    { label: 'API', icon: <ApiIcon />, href: '/docs', external: true },
    { label: 'Help', icon: <HelpIcon />, onClick: () => setHelpDialogOpen(true) },
    {
      label: 'About',
      icon: <InfoIcon />,
      onClick: () => {
        setAboutTab(0);
        setAboutDialogOpen(true);
      },
    },
  ];

  const handleNavItemClick = (item: NavItem) => {
    setNavOpen(false);
    if (item.onClick) item.onClick();
  };

  return (
    <LocalizationProvider dateAdapter={AdapterDayjs}>
      <ThemeProvider theme={theme}>
        <Box
          padding={{ xs: '0rem', sm: '1rem' }}
          display="flex"
          flexDirection="column"
          minHeight="100vh"
        >
          <CssBaseline />
          <Link
            href="#maincontent"
            underline="none"
            sx={{
              position: 'absolute',
              left: '-999px',
              top: 'auto',
              width: '1px',
              height: '1px',
              overflow: 'hidden',
              '&:focus, &:focus-visible': {
                left: '1rem',
                top: '1rem',
                width: 'auto',
                height: 'auto',
                backgroundColor: 'background.paper',
                p: '0.5rem 1rem',
                zIndex: 9999,
                borderRadius: 1,
                boxShadow: 3,
              },
            }}
          >
            Skip to main content
          </Link>
          <AppBar position="fixed">
            <Toolbar>
              <IconButton
                onClick={() => setNavOpen(true)}
                aria-label="Open navigation menu"
                edge="start"
              >
                <MenuIcon />
              </IconButton>
              <IconButton onClick={onClickHome} aria-label="Home">
                <HomeIcon />
              </IconButton>
              <Typography variant="h6" noWrap component="div" sx={{ margin: 1 }}>
                Library of Ladev
              </Typography>
            </Toolbar>
          </AppBar>
          <HelpDialog open={helpDialogOpen} onClose={closeHelpDialog} />
          <AboutDialog open={aboutDialogOpen} onClose={closeAboutDialog} initialTab={aboutTab} />
          <NavDrawer
            open={navOpen}
            onClose={() => setNavOpen(false)}
            items={navItems}
            onItemClick={handleNavItemClick}
          />
          <Box flex="1">
            <Offset />
            <Box id="maincontent" component="main" tabIndex={-1} sx={{ outline: 'none' }}>
              {children}
            </Box>
          </Box>
          <Box>
            <Divider />
            <Box
              paddingTop="0.5rem"
              display="flex"
              flexDirection="column"
              justifyContent="start"
              gap={2}
            >
              <Box textAlign="left" display="flex" flexDirection="column">
                <Typography fontWeight="bold" variant="caption">
                  Site Map
                </Typography>
                <Box textAlign="left" display="flex" flexDirection="row" gap={2}>
                  {navItems.map((item) =>
                    item.href ? (
                      <Link
                        key={item.label}
                        component={item.external ? 'a' : InertiaLink}
                        variant="caption"
                        href={item.href}
                        color="inherit"
                        underline="hover"
                      >
                        {item.label}
                      </Link>
                    ) : (
                      <Link
                        key={item.label}
                        component="button"
                        variant="caption"
                        color="inherit"
                        underline="hover"
                        onClick={item.onClick}
                        sx={{ background: 'none', border: 'none', p: 0, cursor: 'pointer' }}
                      >
                        {item.label}
                      </Link>
                    )
                  )}
                </Box>
              </Box>
            </Box>
          </Box>
        </Box>
      </ThemeProvider>
    </LocalizationProvider>
  );
}
