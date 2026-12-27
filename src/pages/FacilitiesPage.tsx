import { Droplets, PenTool, Shield, Sparkles } from 'lucide-react';

export function FacilitiesPage() {
  const highlights = [
    {
      icon: Sparkles,
      title: 'State-of-the-Art Washing Equipment',
      description:
        'Latest technology in automatic car washing systems for superior cleaning results',
    },
    {
      icon: Shield,
      title: 'Premium Detailing Station',
      description: 'Dedicated areas for professional detailing services with specialized tools',
    },
    {
      icon: PenTool,
      title: 'Self-Service Bays',
      description:
        'Well-maintained self-service stations with high-pressure washers and foam cannons',
    },
    {
      icon: Droplets,
      title: 'Water Recycling System',
      description:
        'Eco-friendly water recycling system that saves water while maintaining cleaning quality',
    },
  ];

  return (
    <div className="py-12">
      <div className="max-w-7xl mx-auto px-4">
        <div className="text-center mb-12">
          <h1 className="text-4xl font-bold text-gray-900 mb-4">Our Facilities</h1>
          <p className="text-xl text-gray-600">
            Experience the best car care with our modern facilities
          </p>
        </div>

        <div className="grid grid-cols-2 gap-8 mb-16">
          <div className="h-96 rounded-lg overflow-hidden">
            <img
              src="https://images.unsplash.com/photo-1620474667459-8b34e10f33c5?ixlib=rb-1.2.1&auto=format&fit=crop&w=1000&q=80"
              alt="Car Wash Facility"
              className="w-full h-full object-cover"
            />
          </div>
          <div className="grid grid-rows-2 gap-8">
            <div className="rounded-lg overflow-hidden">
              <img
                src="https://images.unsplash.com/photo-1600964373031-f0b65789e29b?ixlib=rb-1.2.1&auto=format&fit=crop&w=1000&q=80"
                alt="Interior Detail Station"
                className="w-full h-full object-cover"
              />
            </div>
            <div className="rounded-lg overflow-hidden">
              <img
                src="https://images.unsplash.com/photo-1635774855317-edf3ee4463db?ixlib=rb-1.2.1&auto=format&fit=crop&w=1000&q=80"
                alt="Self Service Station"
                className="w-full h-full object-cover"
              />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-8">
          {highlights.map((item, idx) => {
            const Icon = item.icon;
            return (
              <div key={idx} className="bg-white p-6 rounded-lg shadow-lg">
                <Icon className="h-12 w-12 text-blue-600 mb-4" />
                <h3 className="text-xl font-semibold mb-2">{item.title}</h3>
                <p className="text-gray-600">{item.description}</p>
              </div>
            );
          })}
        </div>

        <div className="mt-16 bg-gray-50 rounded-lg p-8">
          <h2 className="text-2xl font-bold mb-6">Our Equipment</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="bg-white p-6 rounded-lg shadow">
              <h3 className="text-xl font-semibold mb-4">Automatic Wash System</h3>
              <ul className="space-y-2 text-gray-600">
                <li>• Soft-touch foam brushes</li>
                <li>• High-pressure water jets</li>
                <li>• Spot-free rinse system</li>
                <li>• Advanced dryer system</li>
              </ul>
            </div>
            <div className="bg-white p-6 rounded-lg shadow">
              <h3 className="text-xl font-semibold mb-4">Detailing Equipment</h3>
              <ul className="space-y-2 text-gray-600">
                <li>• Professional polishing machines</li>
                <li>• Steam cleaners</li>
                <li>• Vacuum systems</li>
                <li>• LED inspection lighting</li>
              </ul>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
