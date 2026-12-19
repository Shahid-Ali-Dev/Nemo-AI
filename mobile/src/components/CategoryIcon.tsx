// mobile/src/components/CategoryIcon.tsx
import React from 'react';
import { StyleSheet, View } from 'react-native';
import {
  Briefcase,
  Car,
  CreditCard,
  Film,
  Gift,
  HeartPulse,
  Home,
  Laptop,
  MoreHorizontal,
  PiggyBank,
  Repeat,
  ShoppingBag,
  ShoppingCart,
  TrendingUp,
  Utensils,
  Zap,
} from 'lucide-react-native';
import { getCategoryColors } from '../utils/format';

interface Props {
  category: string;
  size?: number;
  iconSize?: number;
}

export function CategoryIcon({ category, size = 40, iconSize = 18 }: Props) {
  const { color, bg } = getCategoryColors(category);

  const renderIcon = () => {
    switch (category) {
      case 'Housing':
        return <Home size={iconSize} color={color} />;
      case 'Groceries':
        return <ShoppingCart size={iconSize} color={color} />;
      case 'Food & Dining':
        return <Utensils size={iconSize} color={color} />;
      case 'Transportation':
        return <Car size={iconSize} color={color} />;
      case 'Utilities & Bills':
        return <Zap size={iconSize} color={color} />;
      case 'Shopping':
        return <ShoppingBag size={iconSize} color={color} />;
      case 'Entertainment':
        return <Film size={iconSize} color={color} />;
      case 'Subscriptions':
        return <Repeat size={iconSize} color={color} />;
      case 'Healthcare':
        return <HeartPulse size={iconSize} color={color} />;
      case 'Debt & EMI':
        return <CreditCard size={iconSize} color={color} />;
      case 'Transfers & Savings':
        return <PiggyBank size={iconSize} color={color} />;
      case 'Salary':
      case 'Salary & Income':
        return <Briefcase size={iconSize} color={color} />;
      case 'Freelance':
        return <Laptop size={iconSize} color={color} />;
      case 'Business':
      case 'Investments':
        return <TrendingUp size={iconSize} color={color} />;
      case 'Gift / Bonus':
        return <Gift size={iconSize} color={color} />;
      default:
        return <MoreHorizontal size={iconSize} color={color} />;
    }
  };

  return (
    <View
      style={[
        styles.wrap,
        {
          width: size,
          height: size,
          borderRadius: size * 0.34,
          backgroundColor: bg,
        },
      ]}
    >
      {renderIcon()}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
