import AuthForm from '@/components/AuthForm';

export const metadata = { title: 'Sign up · Lumen' };

export default function RegisterPage() {
  return <AuthForm mode="register" />;
}
