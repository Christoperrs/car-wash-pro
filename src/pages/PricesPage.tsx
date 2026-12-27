import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check } from 'lucide-react';

interface ServicePackage {
  id: number | string;
  slug?: string;
  name: string;
  price: number;
  duration: string;
  features: string[];
  popular?: boolean;
}

const FALLBACK_PACKAGES: ServicePackage[] = [
  {
    id: 'basic',
    slug: 'basic',
    name: 'Basic Wash',
    price: 29.99,
    duration: '30 mins',
    features: ['Exterior wash', 'Wheel cleaning', 'Hand drying', 'Window cleaning'],
  },
  {
    id: 'premium',
    slug: 'premium',
    name: 'Premium Wash',
    price: 49.99,
    duration: '45 mins',
    features: [
      'Everything in Basic Wash',
      'Interior vacuum',
      'Dashboard cleaning',
      'Tire dressing',
      'Air freshener',
    ],
    popular: true,
  },
  {
    id: 'ultimate',
    slug: 'ultimate',
    name: 'Ultimate Detail',
    price: 149.99,
    duration: '3 hours',
    features: [
      'Everything in Premium Wash',
      'Clay bar treatment',
      'Wax application',
      'Leather conditioning',
      'Engine bay cleaning',
      'Paint protection',
    ],
  },
];

export function PricesPage() {
  const navigate = useNavigate();
  const [packages, setPackages] = useState<ServicePackage[]>(FALLBACK_PACKAGES);
  const [addons, setAddons] = useState<Array<{ name: string; price: number }>>([
    { name: 'Clay Bar Treatment', price: 39.99 },
    { name: 'Paint Protection', price: 79.99 },
    { name: 'Interior Deep Clean', price: 59.99 },
    { name: 'Engine Bay Cleaning', price: 49.99 },
    { name: 'Headlight Restoration', price: 44.99 },
    { name: 'Pet Hair Removal', price: 29.99 },
  ]);

  useEffect(() => {
    fetch('/api/services')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { services?: Array<ServicePackage & { category?: string }> } | null) => {
        if (data?.services && data.services.length > 0) {
          const pkgs = data.services.filter((s) => s.category !== 'addon');
          const fetchedAddons = data.services.filter((s) => s.category === 'addon');
          if (pkgs.length > 0) setPackages(pkgs);
          if (fetchedAddons.length > 0) setAddons(fetchedAddons);
        }
      })
      .catch(() => {
        // fallback already set
      });
  }, []);

  return (
    <div className="py-12">
      <div className="max-w-7xl mx-auto px-4">
        <div className="text-center mb-12">
          <h1 className="text-4xl font-bold text-gray-900 mb-4">Our Pricing</h1>
          <p className="text-xl text-gray-600">Choose the perfect package for your vehicle</p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-8 mb-16">
          {packages.map((pkg) => (
            <div
              key={pkg.id}
              className={`bg-white rounded-lg shadow-lg overflow-hidden ${
                pkg.popular ? 'ring-2 ring-blue-500' : ''
              }`}
            >
              {pkg.popular && (
                <div className="bg-blue-500 text-white text-center py-2">Most Popular</div>
              )}
              <div className="p-6">
                <h3 className="text-2xl font-bold mb-4">{pkg.name}</h3>
                <div className="mb-4">
                  <span className="text-4xl font-bold">${pkg.price}</span>
                  <span className="text-gray-500 ml-2">/ visit</span>
                </div>
                <p className="text-gray-500 mb-6">Duration: {pkg.duration}</p>
                <ul className="space-y-3 mb-6">
                  {(pkg.features || []).map((feat, i) => (
                    <li key={i} className="flex items-center">
                      <Check className="h-5 w-5 text-green-500 mr-2" />
                      <span>{feat}</span>
                    </li>
                  ))}
                </ul>
                <button
                  onClick={() => navigate(`/book?service=${pkg.slug || pkg.id}`)}
                  className="w-full bg-blue-600 text-white py-2 rounded-lg hover:bg-blue-700 transition-colors"
                >
                  Choose Package
                </button>
              </div>
            </div>
          ))}
        </div>

        <div className="bg-gray-50 rounded-lg p-8">
          <h2 className="text-2xl font-bold mb-6">Additional Services</h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {addons.map((addon, idx) => (
              <div
                key={idx}
                className="bg-white p-6 rounded-lg shadow flex justify-between items-center"
              >
                <span className="font-medium">{addon.name}</span>
                <span className="text-blue-600 font-semibold">${addon.price}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="mt-12 text-center text-gray-600">
          <p>* Prices may vary based on vehicle size and condition</p>
          <p>* Additional charges may apply for heavily soiled vehicles</p>
        </div>
      </div>
    </div>
  );
}
