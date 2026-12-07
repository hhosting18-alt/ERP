import { Suspense } from 'react';
import SocialMediaProjectsPage from '@/features/social-media/SocialMediaProjectsPage';

export default function Page() {
  return (
    <Suspense>
      <SocialMediaProjectsPage />
    </Suspense>
  );
}
