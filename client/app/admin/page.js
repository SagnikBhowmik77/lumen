'use client';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth';
import { Splash } from '@/components/ui';
import AdminDashboard from '@/components/AdminDashboard';

export default function AdminPage() {
  const { user } = useAuth();
  const router = useRouter();
  useEffect(() => {
    if (user === null) router.replace('/login');
    else if (user && user.role !== 'admin') router.replace('/');
  }, [user, router]);
  if (!user || user.role !== 'admin') return <Splash />;
  return <AdminDashboard />;
}
