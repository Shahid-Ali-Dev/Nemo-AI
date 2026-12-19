// mobile/src/components/MerchantIcon.tsx
import React, { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import { CategoryIcon } from './CategoryIcon';
import { useTheme } from '../theme/useTheme';

const MERCHANT_DOMAINS: [string, string][] = [
  ['netflix', 'netflix.com'],
  ['spotify', 'spotify.com'],
  ['swiggy', 'swiggy.com'],
  ['zomato', 'zomato.com'],
  ['uber', 'uber.com'],
  ['ola', 'olacabs.com'],
  ['amazon', 'amazon.in'],
  ['prime', 'primevideo.com'],
  ['apple', 'apple.com'],
  ['icloud', 'icloud.com'],
  ['youtube', 'youtube.com'],
  ['google', 'google.com'],
  ['openai', 'openai.com'],
  ['chatgpt', 'openai.com'],
  ['github', 'github.com'],
  ['notion', 'notion.so'],
  ['adobe', 'adobe.com'],
  ['figma', 'figma.com'],
  ['microsoft', 'microsoft.com'],
  ['hotstar', 'hotstar.com'],
  ['disney', 'disneyplus.com'],
  ['blinkit', 'blinkit.com'],
  ['zepto', 'zeptonow.com'],
  ['bigbasket', 'bigbasket.com'],
  ['flipkart', 'flipkart.com'],
  ['myntra', 'myntra.com'],
  ['airtel', 'airtel.in'],
  ['jio', 'jio.com'],
  ['starbucks', 'starbucks.com'],
  ['dominos', 'dominos.co.in'],
  ['mcdonald', 'mcdonalds.com'],
  ['airbnb', 'airbnb.com'],
  ['rapido', 'rapido.bike'],
  ['hdfc', 'hdfcbank.com'],
  ['icici', 'icicibank.com'],
  ['sbi', 'sbi.co.in'],
  ['axis', 'axisbank.com'],
];

function resolveMerchantDomain(description?: string): string | null {
  if (!description) return null;
  const low = description.toLowerCase();
  for (const [keyword, domain] of MERCHANT_DOMAINS) {
    if (low.includes(keyword)) return domain;
  }
  return null;
}

interface Props {
  description?: string;
  category: string;
  size?: number;
  iconSize?: number;
}

export function MerchantIcon({ description, category, size = 40, iconSize = 18 }: Props) {
  const { colors } = useTheme();
  const [failed, setFailed] = useState(false);

  const logoUrl = useMemo(() => {
    const domain = resolveMerchantDomain(description);
    return domain ? `https://www.google.com/s2/favicons?domain=${domain}&sz=128` : null;
  }, [description]);

  if (!logoUrl || failed) {
    return <CategoryIcon category={category} size={size} iconSize={iconSize} />;
  }

  const inner = Math.round(size * 0.62);
  return (
    <View
      style={[
        styles.wrap,
        {
          width: size,
          height: size,
          borderRadius: Math.round(size * 0.34),
          backgroundColor: colors.surface,
          borderColor: colors.border,
        },
      ]}
    >
      <Image
        source={{ uri: logoUrl }}
        style={{ width: inner, height: inner, borderRadius: Math.round(inner * 0.25) }}
        contentFit="contain"
        onError={() => setFailed(true)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    overflow: 'hidden',
  },
});
