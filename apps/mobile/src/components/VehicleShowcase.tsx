import { Image, StyleSheet, Text, View, type ImageSourcePropType } from 'react-native';
import { ShieldCheck } from 'lucide-react-native';
import dzireSedanImg from '../../assets/cars/dzire-sedan.png';
import comfortEvImg from '../../assets/cars/comfort-ev.png';
import peerHatchbackImg from '../../assets/cars/peer-hatchback.png';
import { useTheme } from '../context/ThemeContext';
import {
  formatVehiclePlate,
  getVehicleMeta,
  type VehicleVisualKey
} from '../domain/vehicleVisual';

const STUDIO_CAR_ASSETS: Record<VehicleVisualKey, ImageSourcePropType> = {
  dzire: dzireSedanImg,
  comfort_ev: comfortEvImg,
  peer_hatchback: peerHatchbackImg
};

export interface VehicleShowcaseProps {
  variant: 'thumbnail' | 'hero';
  optionId?: string;
  vehicleName?: string;
  plate?: string;
  badgeText?: string;
  active?: boolean;
}

export function VehicleShowcase({
  variant,
  optionId,
  vehicleName,
  plate,
  badgeText,
  active = false
}: VehicleShowcaseProps) {
  const { theme } = useTheme();
  const meta = getVehicleMeta({ optionId, vehicleName });
  const source = STUDIO_CAR_ASSETS[meta.key];

  if (variant === 'thumbnail') {
    return (
      <View
        style={[
          styles.thumbStage,
          {
            backgroundColor: '#111216',
            borderColor: active ? theme.color.indigo : theme.color.borderSubtle
          }
        ]}
      >
        <Image
          source={source}
          resizeMode="cover"
          accessibilityLabel={`${meta.modelLabel} vehicle preview`}
          style={styles.thumbImage}
        />
      </View>
    );
  }

  const formattedPlate = plate ? formatVehiclePlate(plate) : null;

  return (
    <View
      style={[
        styles.heroCard,
        {
          backgroundColor: '#111216',
          borderColor: theme.color.border
        }
      ]}
    >
      <View style={styles.heroImageFrame}>
        <Image
          source={source}
          resizeMode="cover"
          accessibilityLabel={
            formattedPlate
              ? `${meta.modelLabel} car with license plate ${formattedPlate}`
              : `${meta.modelLabel} preview`
          }
          style={styles.heroImage}
        />

        <View style={styles.heroTopBadges}>
          <View
            style={[
              styles.verifiedPill,
              {
                backgroundColor: 'rgba(11, 11, 13, 0.78)',
                borderColor: 'rgba(255, 255, 255, 0.14)'
              }
            ]}
          >
            <ShieldCheck size={12} color={theme.color.safe} />
            <Text style={[styles.verifiedText, { fontFamily: theme.font.semibold }]}>
              {badgeText ?? 'Verified Vehicle'}
            </Text>
          </View>

          <View
            style={[
              styles.colorPill,
              {
                backgroundColor: 'rgba(11, 11, 13, 0.76)',
                borderColor: 'rgba(255, 255, 255, 0.12)'
              }
            ]}
          >
            <Text style={[styles.colorText, { fontFamily: theme.font.semibold }]}>
              {meta.colorHint}
            </Text>
          </View>
        </View>
      </View>

      <View
        style={[
          styles.plateFooter,
          {
            backgroundColor: theme.color.surfaceRaised,
            borderTopColor: theme.color.border
          }
        ]}
      >
        <View style={styles.modelColumn}>
          <Text
            style={[styles.modelEyebrow, { color: theme.color.muted, fontFamily: theme.font.bold }]}
          >
            VEHICLE MODEL
          </Text>
          <Text
            numberOfLines={1}
            style={[styles.modelTitle, { color: theme.color.ink, fontFamily: theme.font.bold }]}
          >
            {meta.modelLabel}
          </Text>
        </View>

        {formattedPlate ? (
          <View style={styles.hsrpPlate} accessibilityLabel={`Vehicle plate ${formattedPlate}`}>
            <View style={styles.hsrpIndBand}>
              <Text style={styles.hsrpIndText}>IND</Text>
            </View>
            <Text style={[styles.hsrpNumber, { fontFamily: theme.font.bold }]}>
              {formattedPlate}
            </Text>
          </View>
        ) : (
          <View
            style={[
              styles.pendingBadge,
              {
                backgroundColor: theme.color.primarySoft,
                borderColor: theme.color.primaryBorder
              }
            ]}
          >
            <Text
              style={[
                styles.pendingText,
                { color: theme.color.indigo, fontFamily: theme.font.semibold }
              ]}
            >
              {meta.bodyStyle}
            </Text>
          </View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  thumbStage: {
    width: 92,
    height: 52,
    borderRadius: 14,
    borderWidth: 1.5,
    overflow: 'hidden',
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center'
  },
  thumbImage: {
    width: '100%',
    height: '100%'
  },
  heroCard: {
    borderRadius: 18,
    borderWidth: 1,
    overflow: 'hidden',
    marginBottom: 14
  },
  heroImageFrame: {
    width: '100%',
    aspectRatio: 16 / 9,
    maxHeight: 190,
    position: 'relative',
    backgroundColor: '#111216'
  },
  heroImage: {
    width: '100%',
    height: '100%'
  },
  heroTopBadges: {
    position: 'absolute',
    top: 10,
    left: 10,
    right: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8
  },
  verifiedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1
  },
  verifiedText: {
    color: '#F5F6FA',
    fontSize: 11,
    letterSpacing: -0.1
  },
  colorPill: {
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1
  },
  colorText: {
    color: '#D5D8E2',
    fontSize: 11
  },
  plateFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderTopWidth: 1
  },
  modelColumn: {
    flex: 1,
    minWidth: 0
  },
  modelEyebrow: {
    fontSize: 9,
    letterSpacing: 0.9
  },
  modelTitle: {
    fontSize: 15,
    letterSpacing: -0.2,
    marginTop: 2
  },
  hsrpPlate: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F3F4F6',
    borderRadius: 8,
    borderWidth: 1.5,
    borderColor: '#1E2430',
    overflow: 'hidden',
    flexShrink: 0
  },
  hsrpIndBand: {
    backgroundColor: '#1D4ED8',
    paddingHorizontal: 6,
    paddingVertical: 7,
    justifyContent: 'center',
    alignItems: 'center'
  },
  hsrpIndText: {
    color: '#FFFFFF',
    fontSize: 8,
    fontWeight: '800',
    letterSpacing: 0.4
  },
  hsrpNumber: {
    color: '#0B0B0D',
    fontSize: 13.5,
    letterSpacing: 0.8,
    paddingHorizontal: 10,
    paddingVertical: 5,
    fontVariant: ['tabular-nums']
  },
  pendingBadge: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1
  },
  pendingText: {
    fontSize: 11.5
  }
});
