import { useState, useEffect, type ReactNode } from 'react';
import { Head, Link as InertiaLink, router, usePage } from '@inertiajs/react';
import NewAppLayout from '@/layouts/NewAppLayout';
import { Box, Typography, Stack, Card, CardContent } from '@mui/material';
import Link from '@mui/material/Link';
import SearchBarBase from '@/components/SearchBarBase';
import useMediaQuery from '@mui/material/useMediaQuery';
import { useTheme } from '@mui/material/styles';

Index.layout = (page: ReactNode) => <NewAppLayout>{page}</NewAppLayout>;
export default function Index() {
  const theme = useTheme();
  const isLargeScreen = useMediaQuery(theme.breakpoints.up('sm'));
  const url = usePage().url;
  const [isLoading, setIsLoading] = useState<boolean>(false);

  useEffect(() => {
    setIsLoading(false);
  }, [url]);

  const onSubmit = (text: string) => {
    setIsLoading(true);
    router.visit('/search', {
      data: { text },
    });
  };
  return (
    <>
      <Head>
        <title>Library of Ladev</title>
        <meta
          name="description"
          content="A searchable database of Neuro-sama stream transcripts."
        />
      </Head>
      <Box>
        <Typography align="center" variant="h3" component="h1">
          Library of Ladev
        </Typography>
        <Card sx={{ margin: 2 }}>
          <CardContent>
            <Box sx={{ mx: 'auto' }} maxWidth="md" marginBottom="1rem">
              <SearchBarBase
                placeholder={isLargeScreen ? 'Search (leave empty to browse all)' : ''}
                showFullSearchBar={true}
                onSubmit={onSubmit}
                isLoading={isLoading}
              />
            </Box>
            <Typography align="center" sx={{ marginBottom: 2 }}>
              An archive of stream VOD transcripts from the Twitch channel{' '}
              <Link target="_blank" href="https://www.twitch.tv/vedal987">
                vedal987
              </Link>
            </Typography>
            <Typography align="center" variant="h6" component="h2">
              Some example searches:
            </Typography>
            <Stack sx={{ marginTop: 1 }} direction="column" spacing={1}>
              <Link align="center" component={InertiaLink} href="/search?text=meow%20meow%20lol">
                <Typography variant="overline">meow meow lol</Typography>
              </Link>
              <Link
                align="center"
                component={InertiaLink}
                href="/search?text=what%20is%20the%20%2A%20fact%20of%20the%20day"
              >
                With wildcards:{' '}
                <Typography variant="overline">what is the * fact of the day</Typography>
              </Link>
              <Link
                align="center"
                component={InertiaLink}
                href="/search?text=tag%3AThemed%20tag%3ANeuro%20tag%3AEvil"
              >
                With tags: <Typography variant="overline">tag:Themed tag:Neuro tag:Evil</Typography>
              </Link>
              <Typography align="center">
                See <Link href="#help">help</Link> for the full search syntax
              </Typography>
            </Stack>
          </CardContent>
        </Card>
      </Box>
    </>
  );
}
